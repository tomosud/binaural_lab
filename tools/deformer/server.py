#!/usr/bin/env python3
"""Local Binaural Lab server with YouTube ingestion and DeFormer inference."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import threading
import time
from urllib.parse import parse_qs, unquote, urlsplit
import uuid

ROOT = Path(__file__).resolve().parents[2]
SLOTS = ('drums', 'bass', 'vocals', 'piano', 'ac_guitar', 'e_guitar', 'wind', 'pitched_perc', 'keys', 'sitar', 'sfx', 'strings')
API = '/api/deformer/'
MAX_UPLOAD = 500 * 1024 * 1024


def youtube_url(value):
    parsed = urlsplit(value.strip())
    host = parsed.hostname
    if parsed.scheme not in ('http', 'https') or parsed.username or parsed.password:
        raise ValueError('YouTube のURLを入力してください。')
    if host == 'youtu.be':
        video = parsed.path.strip('/')
    elif host in ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'):
        parts = parsed.path.strip('/').split('/')
        video = parse_qs(parsed.query).get('v', [''])[0] if parsed.path == '/watch' else (parts[1] if len(parts) == 2 and parts[0] in ('shorts', 'embed', 'live') else '')
    else:
        raise ValueError('YouTube のURLを入力してください。')
    if not re.fullmatch(r'[A-Za-z0-9_-]{11}', video):
        raise ValueError('YouTube の動画IDを確認してください。')
    return f'https://www.youtube.com/watch?v={video}'


def ffmpeg_path():
    path = shutil.which('ffmpeg')
    if path:
        return path
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


class Cancelled(Exception):
    pass


class Job:
    def __init__(self, root, length, engine):
        self.id = uuid.uuid4().hex
        self.folder = root / self.id
        self.folder.mkdir()
        self.length = length
        self.engine = engine
        self.cancelled = threading.Event()
        self.lock = threading.Lock()
        self.data = dict(id=self.id, state='queued', message='処理待ち', progress=0)

    def update(self, **changes):
        with self.lock:
            self.data.update(changes)

    def snapshot(self):
        with self.lock:
            return dict(self.data)

    def check(self):
        if self.cancelled.is_set():
            raise Cancelled('中止しました。')

    def path(self, filename):
        return f'api/deformer/jobs/{self.id}/files/{filename}'


class SeparationService:
    def __init__(self, checkpoint, device):
        self.checkpoint = checkpoint
        self.device = device
        self.temp = tempfile.TemporaryDirectory(prefix='binaural-deformer-')
        self.root = Path(self.temp.name)
        self.jobs = {}
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.model = None

    def new_job(self, length, engine):
        job = Job(self.root, length, engine)
        self.jobs[job.id] = job
        return job

    def submit(self, job, *, url=None, source=None, title=None):
        self.pool.submit(self.run, job, url, source, title)

    def download(self, job, url):
        import yt_dlp
        job.update(state='running', message='YouTube 音声を取得中…', progress=0)
        def hook(data):
            job.check()
            if data.get('status') == 'downloading':
                total = data.get('total_bytes') or data.get('total_bytes_estimate') or 0
                if total:
                    job.update(progress=min(.15, .15 * data.get('downloaded_bytes', 0) / total))
        options = dict(format='bestaudio/best', noplaylist=True, outtmpl=str(job.folder / 'source.%(ext)s'),
                       quiet=True, progress_hooks=[hook], socket_timeout=30, retries=2)
        if shutil.which('node'):
            options['js_runtimes'] = {'node': {'path': shutil.which('node')}}
        with yt_dlp.YoutubeDL(options) as downloader:
            info = downloader.extract_info(url, download=True)
            source = Path(downloader.prepare_filename(info))
        return source, info.get('title', 'YouTube')

    def convert(self, job, source):
        job.check()
        job.update(state='running', message='音声を44.1 kHzステレオへ変換中…', progress=.15)
        output = job.folder / 'mixture.wav'
        cmd = [ffmpeg_path(), '-nostdin', '-v', 'error', '-y', '-i', str(source), '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_f32le']
        if job.length:
            cmd += ['-t', str(job.length)]
        subprocess.run(cmd + [str(output)], check=True, capture_output=True, timeout=300)
        job.check()
        return output

    def get_model(self):
        if self.model is None:
            import torch
            from deformer import load_model
            if not self.checkpoint.is_file():
                raise FileNotFoundError(f'DeFormerのウェイトがありません: {self.checkpoint.name}。READMEのセットアップを実行してください。')
            device = self.device
            if device == 'auto':
                device = 'cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu'
            if device == 'cpu':
                torch.set_num_threads(max(1, min(8, os.cpu_count() or 4)))
            self.model = load_model(self.checkpoint, device=device)
            if tuple(self.model.cfg.sources) != SLOTS:
                raise ValueError('12ステム版 DeFormer のチェックポイントを指定してください。')
            print(f'DeFormer loaded on {device}', flush=True)
        return self.model

    def separate(self, job, mixture):
        import numpy as np
        import soundfile as sf
        import torch
        from deformer import Separator
        from tiled import tiled_forward
        job.update(message='DeFormerモデルを準備中…', progress=.2)
        model = self.get_model()
        cfg = model.cfg
        waveform, rate = sf.read(mixture, dtype='float32', always_2d=True)
        if rate != cfg.sample_rate or waveform.shape[1] != 2 or not len(waveform):
            raise ValueError('音声形式がDeFormerの入力と一致しません。')
        n = len(waveform)
        seg = cfg.segment_samples
        padded = np.zeros((2, max(n, seg)), dtype=np.float32)
        padded[:, :n] = waveform.T
        starts = Separator(model)._window_starts(padded.shape[1])
        weight = np.maximum(.01, .5 - .5 * np.cos(2 * np.pi * np.arange(seg) / seg)).astype(np.float32)
        out = np.zeros((12, n), np.float32)
        norm = np.zeros(n, np.float32)
        device = next(model.parameters()).device
        started = time.perf_counter()
        with torch.inference_mode():
            for index, start in enumerate(starts):
                job.check()
                job.update(message=f'DeFormerで分離中 {index + 1}/{len(starts)}', progress=.2 + .75 * index / len(starts))
                chunk = torch.from_numpy(padded[:, start:start+seg]).unsqueeze(0).to(device)
                # Stereo output is reduced to one point source per instrument after separation.
                if device.type in ('mps', 'cpu'):
                    def report(message):
                        job.check()
                        job.update(message=f'{index + 1}/{len(starts)} · {message}')
                    prediction = tiled_forward(model, chunk, report)
                else:
                    prediction = model(chunk)
                pred = prediction[0].float().cpu().mean(dim=1).numpy()
                count = min(seg, n-start)
                out[:, start:start+count] += pred[:, :count] * weight[:count]
                norm[start:start+count] += weight[:count]
                if index == 0:
                    print(f'First 4 s window: {time.perf_counter()-started:.1f} s ({device})', flush=True)
        out /= np.maximum(norm, 1e-8)
        paths = {}
        for slot, samples in zip(SLOTS, out):
            job.check()
            filename = f'{slot}.wav'
            sf.write(job.folder / filename, samples, rate, subtype='FLOAT')
            paths[slot] = job.path(filename)
        return paths

    def run(self, job, url, source, title):
        try:
            job.check()
            if url:
                source, title = self.download(job, url)
            mixture = self.convert(job, source)
            if job.engine == 'download':
                result = dict(audio=job.path('mixture.wav'))
            else:
                result = dict(stems=self.separate(job, mixture))
            job.check()
            job.update(state='done', message='分離準備完了', progress=1, title=title, **result)
        except Cancelled as exc:
            job.update(state='error', message=str(exc))
        except Exception as exc:
            job.update(state='error', message=str(exc)[:700])
            print(f'Job {job.id}: {exc}', flush=True)
        finally:
            if source and source.is_file() and source.parent == job.folder and source.name != 'mixture.wav':
                source.unlink(missing_ok=True)


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream'}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def json(self, value, status=200):
        body = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def allowed_origin(self):
        origin = self.headers.get('Origin')
        return not origin or urlsplit(origin).netloc == self.headers.get('Host')

    def job_route(self):
        match = re.fullmatch(API + r'jobs/([0-9a-f]{32})(?:/files/([a-z_]+\.wav))?', urlsplit(self.path).path)
        return (self.server.service.jobs.get(match[1]), match[2]) if match else (None, None)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == API + 'health':
            return self.json({'ready': self.server.service.checkpoint.is_file()})
        if path.startswith(API):
            job, filename = self.job_route()
            if not job:
                return self.json({'error': 'ジョブがありません。'}, 404)
            if not filename:
                return self.json(job.snapshot())
            file = job.folder / filename
            if job.snapshot()['state'] != 'done' or not file.is_file():
                return self.json({'error': '音声がありません。'}, 404)
            self.send_response(200)
            self.send_header('Content-Type', 'audio/wav')
            self.send_header('Content-Length', str(file.stat().st_size))
            self.end_headers()
            with file.open('rb') as stream:
                shutil.copyfileobj(stream, self.wfile)
            return
        if any(part.startswith('.') for part in unquote(path).split('/') if part):
            return self.send_error(404)
        return super().do_GET()

    def do_POST(self):
        job = None
        try:
            if not self.allowed_origin() or urlsplit(self.path).path != API + 'jobs':
                return self.json({'error': '無効なリクエスト'}, 403)
            query = parse_qs(urlsplit(self.path).query)
            length = int(query.get('length', ['30'])[0])
            engine = query.get('engine', ['local'])[0]
            if length not in (0, 4, 15, 30, 60) or engine not in ('local', 'download'):
                raise ValueError('無効な処理設定です。')
            size = int(self.headers.get('Content-Length', 0))
            if not 0 < size <= MAX_UPLOAD:
                raise ValueError('音声ファイルは500 MB以下を指定してください。')
            if engine == 'local' and not self.server.service.checkpoint.is_file():
                raise ValueError('DeFormerチェックポイントがありません。READMEのセットアップを実行してください。')
            content = self.headers.get('Content-Type', '')
            if content.startswith('application/json'):
                if size > 4096:
                    raise ValueError('URLが長すぎます。')
                url = youtube_url(json.loads(self.rfile.read(size))['url'])
                job = self.server.service.new_job(length, engine)
                self.server.service.submit(job, url=url)
            else:
                job = self.server.service.new_job(length, engine)
                filename = Path(unquote(self.headers.get('X-Filename', '音声ファイル'))).name
                source = job.folder / 'upload.audio'
                with source.open('wb') as stream:
                    remaining = size
                    while remaining:
                        data = self.rfile.read(min(remaining, 1024 * 1024))
                        if not data:
                            raise ValueError('アップロードが中断されました。')
                        stream.write(data)
                        remaining -= len(data)
                self.server.service.submit(job, source=source, title=filename)
            return self.json({'id': job.id}, 202)
        except (ValueError, TypeError, KeyError, AttributeError, OSError) as exc:
            if job:
                job.update(state='error', message=str(exc))
            return self.json({'error': str(exc)}, 400)

    def do_DELETE(self):
        job, filename = self.job_route()
        if not self.allowed_origin() or not job or filename:
            return self.json({'error': '無効なジョブ'}, 404)
        job.cancelled.set()
        return self.json({'cancelled': True})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--checkpoint', type=Path, default=ROOT / 'deformer/models/deformer_s.pt')
    parser.add_argument('--device', choices=('auto', 'cpu', 'mps', 'cuda'), default='auto')
    parser.add_argument('--port', type=int, default=8090)
    args = parser.parse_args()
    server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    server.service = SeparationService(args.checkpoint.resolve(), args.device)
    print(f'Binaural Lab / DeFormer: http://127.0.0.1:{args.port}/deformer/', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        for job in server.service.jobs.values():
            job.cancelled.set()
        server.service.pool.shutdown(wait=True, cancel_futures=True)
        server.service.temp.cleanup()
        server.server_close()


if __name__ == '__main__':
    main()
