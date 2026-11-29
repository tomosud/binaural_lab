// カメラで頭部追跡をしている間、カメラの映像を画面の右下に小さく出す（どのページでも同じ見た目）
// 使い方: setCamPreview(video要素, true / false)
// 映像は鏡像（左右反転）で表示する。追跡の計算は元の映像で行うので、見た目だけの反転。

const CSS = `
video.cam-float {
  position: fixed;
  right: 12px;
  bottom: 12px;
  width: 160px;
  height: auto;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  transform: scaleX(-1);
  border-radius: 8px;
  border: 2px solid rgba(255, 255, 255, 0.6);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
  background: #000;
  z-index: 1000;
  pointer-events: none;
  display: block !important;
  opacity: 1 !important;
}
@media (max-width: 600px) {
  video.cam-float { width: 112px; }
}
`;

function installCss() {
  if (document.getElementById('cam-float-css')) return;
  const s = document.createElement('style');
  s.id = 'cam-float-css';
  s.textContent = CSS;
  document.head.appendChild(s);
}

export function setCamPreview(video, on) {
  if (!video) return;
  installCss();
  video.classList.toggle('cam-float', !!on);
  if (on) video.hidden = false;
}
