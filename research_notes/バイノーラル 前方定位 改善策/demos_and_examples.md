# ヘッドホンで前方定位（前後判別・前方の頭外定位）を体験・比較できる公開デモ／音源／試聴テスト

検証レベルの凡例:
- **[V-oEmbed]** YouTube oEmbed API でタイトルと投稿者を取得し、動画が実在することを確認済み（再生数は取得できていない）
- **[V-page]** ページを取得して内容を確認済み
- **[V-link]** 公式ページや公式ドキュメントからのリンクとしてのみ確認（リンク先そのものは取得していない）
- **[S]** 検索結果のタイトル・スニペットのみ（未取得なので **未検証** 扱い）
- **[X]** 取得に失敗、または消滅している可能性が高い

## Q1. 前方成分の強い有名なバイノーラル録音（Virtual Barber Shop、3Dio、KU100 など）

### Takeaway
前方定位を聴き比べる定番の基準は QSound の「Virtual Barber Shop」で、QSound 公式ページから YouTube 版にリンクがある。3Dio と KU100 のダミーヘッド録音（YouTube）はタイトルと投稿者まで確認できた。日本語の資料では、個人の録音アーカイブが「前方は定位しにくい」という所感付きで WAV を公開しており、実録音でも前方が弱いことを示す実例として使える。

### Cited Findings
- **Virtual Barber Shop（QSound）**: QSound 公式のバイノーラルデモページ。1996 年に QSound の顧客向けに制作された作品で、登場人物は Manuel と Luigi。同じページに Jungle Night、Binaural Hearing 101/102 もあるが、こちらは Flash 版で、今のブラウザでは再生できない可能性が高い。[V-page] — [QSound Binaural Audio Demos](https://qsound.com/demos/binaural-audio.htm)
  - 公式ページから張られている YouTube 長尺版は「Virtual Barber Shop (Audio...use headphones, close ur eyes)」（投稿者 LovelyVirus）。[V-oEmbed] — [YouTube IUDTlvagjJA](https://www.youtube.com/watch?v=IUDTlvagjJA)
  - 聴きどころ: 耳元のハサミやバリカン（側方・後方の近接音）は強く定位するのに対し、正面に来る声やハサミは頭内か上方に寄りやすいこと。前方が「抜ける」かどうかを自作レンダラーと比べる基準になる。
  - 再生数について: 「2007 年の投稿以来ほぼ 4,000 万回」と書いた記事があるが、QSound は制作を 1996 年としていて、年が食い違う。現在の再生数も、どのアップロードが元動画かも確認できていない。— [MEL Magazine](https://melmagazine.com/en-us/story/why-are-so-many-dudes-losing-their-shit-over-8d-audio)、[Know Your Meme](https://knowyourmeme.com/memes/holophonic-sounds)（どちらも検索スニペットのみ）
- **KU100 + 映像デモ**: 「[002-binaural] KU100 and 2D-video demo」（CPDLabs）。[V-oEmbed] — [YouTube _7vwbm65CdM](https://www.youtube.com/watch?v=_7vwbm65CdM)
  - 聴きどころ: 映像で音源の位置が見えるので、視覚が前方定位を助ける効果（視覚キャプチャ）を体験できる。映像を見る場合と目を閉じる場合で比べるとよい。
- **3Dio Free Space テスト**: 「ASMR Binaural Microphone Test: 3Dio Free Space.」（ASMR ZBS）。[V-oEmbed] — [YouTube IDm4vdKqa80](https://www.youtube.com/watch?v=IDm4vdKqa80)
  - 聴きどころ: 頭の周りを回る音が正面を通る瞬間に、音像が頭内に潰れるか、前方に出たまま保たれるか。3Dio は頭部のない耳型マイク（頭部の遮蔽がない）ため、KU100 と比べると両耳間の手がかりの違いが分かる。
- **一般的なバイノーラル録音テスト**: 「Video of Binaural Recording Test. HEADPHONES REQUIRED.」（MiCOM Labs）。[V-oEmbed] — [YouTube -yUX6qRONqU](https://www.youtube.com/watch?v=-yUX6qRONqU)
- **日本語・ダミーヘッドの周りを動きながら話す ASMR**: 「【ASMR/無修正】ダミヘの周りを動いて喋って…」（佳月ゼロ式&Zerotic-voice.）。[V-oEmbed] — [YouTube A4kIjgY6OBQ](https://www.youtube.com/watch?v=A4kIjgY6OBQ)
  - 聴きどころ: 日本語の声がダミーヘッドの周りを一周する。声は前方定位のいちばん難しい素材なので、正面で話しているときに頭外の正面に聞こえるか、頭内や後方に聞こえるかを確かめる。
- **KU100 関連（未検証）**: 「Binaural - Tête Neumann KU100」[S] — [YouTube GYHq3pfrO6U](https://www.youtube.com/watch?v=GYHq3pfrO6U)。「The Best Ways To Use A Binaural Microphone (feat. Neumann KU100)」[S] — [YouTube tNZ6HqNJjTc](https://www.youtube.com/watch?v=tNZ6HqNJjTc)
- **3Dio 関連・自作ダミーヘッド（未検証）**: 「Binaural Audio Recording」[S] — [YouTube vGt9DjCnnt0](https://www.youtube.com/watch?v=vGt9DjCnnt0)。「Do Binaural Recordings Sound Bad With Speakers?」[S] — [YouTube C9t09PhEo2E](https://www.youtube.com/watch?v=C9t09PhEo2E)。日本語の自作ダミーヘッド動画として「ダミーヘッド？【プロトタイプ】登山動画の音をもっと良くしたい！」[S] — [YouTube TcHrX0AspG4](https://www.youtube.com/watch?v=TcHrX0AspG4)、「【ASMR】マイク自作っ♡ 激安ダミーヘッド工作」[S] — [YouTube o2YFzU2FkIc](https://www.youtube.com/watch?v=o2YFzU2FkIc)
- **日本語・個人の録音アーカイブ（ビデオ工房トパーズ「AUDIO MINI MUSEUM」）**: 1970 年代の簡易バイノーラルマイク（BIM-88 / HM-100 / HM-200 など）、DH-5、NT-SF1 で録った野外 WAV を多数公開している。2021 年 7 月 23 日・24 日の清瀬松山緑地の録音には「ほとんどの人は、前方は定位しにくいようです」「前方は定位しにくいです」という注記がある。WAV はサイト内の相対パスで公開されていて（例: /WAV-DATA/210723_001_Tr1_4_Binaural_Normalize.wav）、ステレオ録音との比較音源もある。[V-page] — [バイノーラル録音・バイノーラルマイク](http://www.video-koubou-topaz.jp/AUDIO-MINI-MUSEUM-BINAURL.html)
  - 聴きどころ: 実際のダミーヘッド録音でも、非個人化の状態では前方が弱いこと。自作レンダラーが劣っているのか、非個人化 HRTF に共通する限界なのかを切り分ける基準になる。マイクの機種による違いも聴き比べられる。
- **前後が反転して聞こえる例（日本語 Q&A）**: バイノーラル音声をイヤホンで聴くと前後が逆に感じる、という質問。[S] — [Yahoo!知恵袋](https://detail.chiebukuro.yahoo.co.jp/qa/question_detail/q13263676938)

### Inferences
- 有名なバイノーラル録音でも「正面」はいちばん弱い。そのため自作レンダラーの評価では、合格条件を「前方が完璧に出る」ではなく「既存の定番録音と同程度以上」とするのが現実的だと考えられる。
- 同じ「頭の周りを回る」素材でも、録音系によって前方の出方が変わるはず。3Dio は頭部の遮蔽がなく、KU100 は頭部と胴体があり、簡易ダミーヘッドはさらに単純。これらを比べると、前方感に効いている手がかりを切り分けやすい。

### Gaps
- YouTube の再生数は oEmbed では取れない。動画ページの取得も試していないため、どの動画についても再生数は記載していない。
- 以下は今回の検索・取得範囲で見つからず、URL を記載していない。Hooke Verse の公式デモ、Sennheiser AMBEO の公式バイノーラルデモ、Dolby Atmos のヘッドホン用デモトレーラー、3Dio 公式チャンネルの前後ウォークアラウンド動画、「binaural front back test」という明示的なタイトルの動画。
- QSound 公式ページの短尺版などの Flash デモが今も再生できるかは確認していない。

## Q2. 合成（HRTF レンダリング）で音源を頭の周りに動かすデモと、HRTF セットを比較するデモ

### Takeaway
HRTF レンダリングで前後の手がかりを直接確認できる、公開済みで確認の取れた合成デモは少ない。商用製品（Sony 360 Reality Audio、PS5 Tempest 3D）は、個人化した HRTF を体験する手段として公式に存在が確認できる。ただし YouTube 上の「HRTF 比較」動画は信頼できるものを特定できなかった。

### Cited Findings
- **Sony 360 Reality Audio のパーソナライズ**: Headphones Connect アプリで左右の耳を撮影し、耳の形を解析して最適化する、と公式サポートに記載がある。[S] — [Sony サポート記事](https://www.sony.ie/electronics/support/articles/00233341)
  - サンプル音源は「360 Reality Audio Live」アプリでダウンロードできると、Sony の製品ページに記載がある。[S] — [Sony 360 Reality Audio](https://www.sony.co.uk/electronics/360-reality-audio)
  - CES のデモでは、写真ではなく耳内センサーで個人 HRTF を測っていたと報じられている。[S] — [TechRadar](https://www.techradar.com/news/first-look-sony-360-reality-audio)、[Engadget](https://www.engadget.com/2019/09/06/sony-360-reality-audio-headphone-calibration-hands-on)
  - 聴きどころ: 耳写真による最適化をオンにした場合とオフにした場合で、前方ボーカルの定位が変わるか。個人化による改善幅を測る、市販品側の基準になる。
- **PS5 Tempest 3D Audio**: 設定 > サウンド > 3D オーディオ（ヘッドホン）で「パーソナライズ 3D オーディオプロファイルを作成」を選ぶ。音を聴き、その位置と方向を答える形式でプロファイルを選ぶ。[S]（PlayStation 公式サポートのスニペット）— [How to set up 3D audio on PS5 consoles](https://www.playstation.com/en-us/support/hardware/3d-audio-ps5/)
  - 参考になる点: 「聴取テストの結果から HRTF プリセットを選ぶ」という UI そのものが、ブラウザレンダラーの HRTF 選択 UI の参考になる。
- **HRTF の個人化と前後誤判定**: 個人化 HRTF は前後誤判定を減らし、仰角誤差も改善する。一方、方位角の改善は有意でなかったと報告されている（方位は ITD が主な手がかりのため）。[S] — [HRTF Estimation in the Wild (arXiv)](https://arxiv.org/pdf/2311.03560)
- **頭部トラッキングの効果**: 頭部トラッキングで前後誤判定が減り、頭外定位感が改善すると報告されている。[S] — [MDPI/PMC 系論文 PMC2814998 のスニペット経由](https://pmc.ncbi.nlm.nih.gov/articles/PMC2814998)（検索 AI の要約のため、論文名と文言は要確認）
- **日本語の実験報告（ダミーヘッド＋イヤホン）**: 単純なダミーヘッドで収音した音をイヤホンで聴くと、正中面（前後方向を含む）の定位は非常にあいまいで、頭内定位が多い。頭部運動がある条件では誤りが大きく減る。[S] — [映像情報メディア学会誌 Vol.68 No.8 (2014) pp.608–611](https://www.jstage.jst.go.jp/article/itej/68/8/68_608/_pdf)

### Inferences
- HRTF セットの比較を自分の耳で体験する手段としては、YouTube の固定動画よりも、PS5 や Sony の「個人化あり／なしの切り替え」と、次の Q3 の Web デモのほうが確実だと考えられる。
- 自作レンダラーでも「HRTF を複数用意し、聴取テストで選ばせる」方式（PS5 型）を採ると、前方定位の改善に直結する可能性が高い。これは Q5 の個人化研究とも整合する。

### Gaps
- Steam Audio、Apple の空間オーディオ、Resonance Audio の公式比較動画、それに「HRTF comparison」と題した YouTube 動画は、信頼できる URL を特定できなかった。
- Sony 360RA と PS5 のページは検索スニペットで確認しただけで、ページの取得はしていない。

## Q3. ブラウザ（Web Audio）で試せるインタラクティブなデモ

### Takeaway
今すぐブラウザで試せて、内容まで確認できたのは次の 2 つ。MDN の PannerNode（HRTF）空間化デモと、onlinesoundtest の「3D Directional Sound Test」（Web Audio 内蔵の HRTF で 8 方向と上下を鳴らす）。Omnitone のデモページは存在するが、SPA のため中身は確認できていない。Resonance Audio の旧デモ（rawgit）と 3D Tune-In Online Toolkit は、到達できなかったか、消滅している可能性が高い。

### Cited Findings
- **MDN「Web audio spatialization basics」のブームボックスデモ**: ライブデモは https://mdn.github.io/webaudio-examples/spatialization/ 、ソースは https://github.com/mdn/webaudio-examples/tree/main/spatialization 。PannerNode の向き（orientation）を回すデモで、180° 回すと音が後方へ投射される。[V-link]（MDN ドキュメントを取得してリンクを確認。デモページそのものは未取得）— [MDN Web audio spatialization basics](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Web_audio_spatialization_basics)
  - 参考になる点: Chrome や Firefox に内蔵された HRTF パンナー（panningModel='HRTF'）の、前方の出方の基準になる。自作レンダラーはこれより前方が出ることが最低ラインと考えられる。
- **3D Directional Sound Test（onlinesoundtest.pages.dev）**: 地図上の点（前・右前・右・右後・後・左後・左・左前、それに上下）をクリックすると、その方向から音が鳴る。円周スイープもある。ページ自身が「Web Audio API の内蔵 HRTF パンナー（全員共通の汎用モデル）」を使っていると説明している。前後は ITD/ILD がほぼ同じで外耳による音色変化に頼るため、汎用 HRTF では前後の取り違えが起きやすい、とも書いている。例示されたセッションでは左右の誤りが 0 だったのに対し、24 回中 6 回が前後反転だった。対策として、極性と左右の確認、OS のバーチャルサラウンドをオフにすること、有線ヘッドホンの使用を挙げている。[V-page] — [3D Directional Sound Test](https://onlinesoundtest.pages.dev/3d-directional-sound-test)
  - 参考になる点: 前後判別クイズの UI としてそのまま参考にできる。同じ 8 方向の課題を自作レンダラーで作ると、ブラウザ内蔵 HRTF との A/B 比較ができる。
- **Omnitone（Google）**: README に「Omnitone Demos: https://googlechrome.github.io/omnitone/#home」と、examples ディレクトリ https://github.com/GoogleChrome/omnitone/tree/master/examples が記載されている。Omnitone は Ambisonics を HRTF でバイノーラルにデコードするライブラリで、Resonance Audio Web SDK の中核でもある。[V-link]（README は取得済み。デモ本体は SPA で中身を取得できなかった）— [GoogleChrome/omnitone](https://github.com/GoogleChrome/omnitone)、[Google Open Source Blog](https://opensource.googleblog.com/2016/07/omnitone-spatial-audio-on-web.html)
- **Resonance Audio Web SDK のデモ**: 公式の getting-started ページにあるデモリンクはすべて cdn.rawgit.com 配下を指している（hello-world、vs-pannernode、room-models、birds、treasure-hunt）。rawgit はサービス終了済みのため、リンク切れの可能性が高い。resonance-audio.github.io/resonance-audio-web-sdk/examples/ は 404 だった。[X] — [Resonance Audio Getting Started (Web)](https://resonance-audio.github.io/resonance-audio/develop/web/getting-started.html)
  - 補足: 特に「vs-pannernode」（Resonance と Web Audio 内蔵 PannerNode の比較）は前方定位の比較に最適な題材なので、GitHub の examples を手元で動かす価値がある。リポジトリは https://github.com/resonance-audio/resonance-audio-web-sdk（Omnitone の README に記載）。
- **3D Tune-In Online Toolkit**: 2019 年の論文が online-toolkit.3d-tune-in.eu をオンライン版として紹介している。今回の取得では TLS エラーになり、到達できなかった。[X] — [PMC6411112 (PLoS ONE 2019)](https://pmc.ncbi.nlm.nih.gov/articles/PMC6411112)、[@reactify/3dti-toolkit (npm)](https://www.npmjs.com/package/@reactify/3dti-toolkit)（JS 移植版で、SOFA または .3dti-hrtf を読み込めるが、残響は未対応）
- **SONICOM / Imperial College**: 2026 年の記事によれば、非プログラマー向けの無料バイノーラルツール群（3D Tune-In 系を含む）を公開している。outputs ページは 403 で中身を確認できなかった。[S] — [Imperial: Free binaural tools…(2026)](https://www.imperial.ac.uk/news/articles/research-groups/sonicom-project-articles/2026/free-binaural-tools-not-just-for-the-binaural-researcher-for-everyone/)、[Sound On Sound](https://www.soundonsound.com/news/imperial-college-london-releases-free-binaural-tools)
- **PlugSonic**: Web とモバイルで動くバイノーラル音響作品の制作プラットフォーム（3D Tune-In ベース）。[S] — [arXiv 2008.04638](https://ar5iv.labs.arxiv.org/html/2008.04638)
- **JSAmbisonics**: ライブデモがあり、Ambisonics の音場を前後に鏡映する機能を含む（定位テストではない）。[S] — [GitHub DrWig/JSAmbisonics](https://github.com/DrWig/JSAmbisonics)
- **UBC の物理学プロジェクトのデモ**: Three.js、Tomasz Wozniak の HRTF Panner、CIPIC HRTF を使った音源定位デモ。[S] — [Physics Sound Localization Demo](https://phys420.phas.ubc.ca/p420_2020/donnafan/construction.html)
- **Ircam binauralFIR**: Web Audio 互換のバイノーラル FIR ライブラリ。[S] — [binauralFIR doc](https://cdn.jsdelivr.net/gh/Ircam-RnD/binauralFIR@next-master/doc/index.html)
- **ITD/ILD の聴覚デモ（auditoryneuroscience.com）**: 500 Hz のトーンピップで、ITD だけ、または ILD だけを変えて聴ける（左右方向のみで、前後は扱わない）。[S] — [Binaural Cues and Cue Trading - Audio Demos](https://auditoryneuroscience.com/node/60)、[Acoustic cues for sound location](https://auditoryneuroscience.com/node/56)

### Inferences
- 今すぐ確実に使える比較基準は 2 つ。ブラウザ内蔵 HRTF を体験できる MDN デモと、8 方向を鳴らせる 3D Directional Sound Test。自作レンダラーで同じ刺激（同じ方位セットと同じ音源）を用意して A/B 比較するのが、最も手早い評価法だと考えられる。
- 3D Directional Sound Test の例（前後反転 6/24 = 25%、左右誤り 0）は、汎用 HRTF の典型的な性能として、改善目標の目安にできる。ただし、これはページ作者が示した 1 セッションの例にすぎない。

### Gaps
- Omnitone のデモ本体が今のブラウザで動くか、どんなデモ（回転や移動）が含まれるかは確認できていない。
- 3D Tune-In Online Toolkit と SONICOM のツールが現在使えるかは、TLS エラーと 403 のため確認できていない。
- 「binaural.js」と名乗る特定のデモ、SOFA をブラウザで読み込んで HRTF を切り替えられる公開デモは、信頼できるものを見つけられなかった。

## Q4. 前後判別や HRTF マッチングのオンライン試聴テスト・アプリ

### Takeaway
一般の人がすぐ使える前後判別テストとして確認できたのは、3D Directional Sound Test（Web）と、PS5 のパーソナライズ 3D オーディオプロファイル（ゲーム機）。個人化アプリとしては、Sony の耳写真による最適化が公式に存在する。Embody や Apple のパーソナライズ空間オーディオは今回確認していない。

### Cited Findings
- **3D Directional Sound Test**: 前後判別を自分で試せる Web テスト（詳細は Q3）。[V-page] — [onlinesoundtest](https://onlinesoundtest.pages.dev/3d-directional-sound-test)
- **PS5 のパーソナライズ 3D オーディオプロファイル**: 音を聴いて位置と方向に答え、プロファイルを決める。作成後は「パーソナライズ 3D オーディオプロファイルを適用」をオンにでき、オフにするとプリセットのプロファイルに戻る。[S] — [PlayStation Support](https://www.playstation.com/en-us/support/hardware/3d-audio-ps5/)
- **Sony Headphones Connect の 360RA 耳写真最適化**: [S] — [Sony サポート](https://www.sony.ie/electronics/support/articles/00233341)
- **KORG の試聴体験（日本語）**: コルグのデモ体験で「左右上下をどのくらい感じたか」をボードに貼って採点する形式の試聴会が紹介されている。[S] — [週刊アスキー](https://weekly.ascii.jp/elem/000/001/581/1581432/)
- **立体録音部（日本語の iOS アプリ）**: 立体音響を体験できるアプリとして App Store に掲載されている（内容は未確認）。[S] — [App Store 立体録音部](https://apps.apple.com/us/app/%E7%AB%8B%E4%BD%93%E9%8C%B2%E9%9F%B3%E9%83%A8-%E7%AB%8B%E4%BD%93%E9%9F%B3%E9%9F%BF%E4%BD%93%E9%A8%93%E3%82%A2%E3%83%97%E3%83%AA/id375998101?uo=4)

### Inferences
- PS5 方式（聴取テスト → プリセット HRTF を選択）は、ブラウザで実装できる最も現実的な「個人化」だと考えられる。前後判別クイズの正答率で HRTF セットをランク付けする UI が、そのまま参考になる。

### Gaps
- Embody (Immerse)、Apple のパーソナライズ空間オーディオ、Dirac や Genelec Aural ID などの HRTF 個人化サービスは、今回の検索範囲で調べていない。
- 研究機関が公開しているオンラインの前後判別テスト（結果を集計するもの）は見つからなかった。

## Q5. 前後誤判定とコーン・オブ・コンフュージョンを解説する教育動画（日本語を含む）

### Takeaway
前後誤判定（頭内定位・頭外定位）を音付きで解説する日本語動画は、信頼できるものを特定できなかった。代わりに、日本語の技術資料・論文（ITE 学会誌、法政大、JAS Journal）と英語の解説ページで仕組みは裏付けられる。

### Cited Findings
- 前後の音源は両耳間の手がかり（ITD/ILD）がほぼ同じになるため、前後判別はスペクトル手がかりに依存する。[S] — [PMC2814998](https://pmc.ncbi.nlm.nih.gov/articles/PMC2814998)、[auditoryneuroscience.com: Acoustic cues for sound location](https://auditoryneuroscience.com/node/56)
- **法政大学（2023）**: HRTF を畳み込んだ音の定位実験で、前後の混同率は楽器によって異なり、スネアでは 0.125、バイオリンでは 0.375 だった。[S] — [法政大 19K1032.pdf](https://www.slp.k.hosei.ac.jp/doc/2023/19K1032.pdf)
- **ITE 学会誌（2014）**: 単純なダミーヘッドとイヤホンでは正中面の定位があいまいで、頭内定位が多い。頭部運動で誤りが大幅に減る。[S] — [J-STAGE](https://www.jstage.jst.go.jp/article/itej/68/8/68_608/_pdf)
- **JAS Journal**: バイノーラル収音と再生についての日本語解説（2020 年 1 月号）と、ハイレゾのバイノーラルボイス作品『キラボシチューン』の制作報告（2018 年 5 月号）。[S] — [JAS 2020/01](https://www.jas-audio.or.jp/journal-pdf/2020/01/202001_011-018.pdf)、[JAS 2018/05](https://www.jas-audio.or.jp/jas_cms/wp-content/uploads/2018/05/201805_010-014.pdf)
- **英語の解説記事（8D audio との違い）**: vrtonung.de は「左右はよく分かるが前後は難しい」と説明している。Digital Trends は、いわゆる 8D は単なるステレオパンニングだと指摘している。[S] — [vrtonung.de](https://vrtonung.de/en/?p=871)、[Digital Trends](https://digitaltrends.com/home-theater/what-is-8d-audio)

### Inferences
- 日本語で「前後誤判定」を体験付きで説明する素材がない。そのため、自作レンダラーのチュートリアル（前方の音、後方の音、頭部運動ありの音を比較する機能）は、日本語圏では独自の価値を持ち得る。

### Gaps
- 日本語の YouTube 解説動画（「前後の誤判定」「コーン・オブ・コンフュージョン」「頭外定位」）は、検索ではヒットしなかった。
- 東北大学 RIEC（鈴木・坂本研）と NHK 技研は、研究や展示（技研公開での 22.2ch のヘッドホン再生など）は確認できた。しかし今すぐ聴けるオンライン音源は見つからなかった。— [KAKEN 24240016](https://kaken.nii.ac.jp/grant/KAKENHI-PROJECT-24240016/)、[RIEC 要覧](https://www.riec.tohoku.ac.jp/youran/riec_youran2024-2025/pageindices/index52.html)、[AV Watch 2009 NHK](https://av.watch.impress.co.jp/docs/news/20090420_127881.html)、[ITmedia 2014](https://www.itmedia.co.jp/news/article/1406/05/1140605158/2)

## Q6. 前後誤判定の低減やスペクトル手がかり強調の論文に付属する音声例

### Takeaway
スペクトル強調で前後誤判定を減らす研究（HKUST の So / Ngan ら）や、千葉工大・飯田研の個人化 HRTF 研究は確認できた。しかし、公開された補足音声（試聴用の刺激）は見つけられなかった。

### Cited Findings
- **So et al. (2011, Human Factors)**: 非個人化 HRTF のスペクトルを操作して手がかりを強調し、定位誤差を最大 70%、前後誤判定を 66% 減らしたと報告している。[S] — [HKUST PDF](https://www.ieda.ust.hk/dfaculty/so/pdf/So-et-al-2011-HumanFactors.pdf)
- **Ngan et al. (2010, Ergonomics)**: 後方中央の音について、非個人化 HRTF の定位誤差が 22% 減り、聴取者の 65% で前後誤判定率が下がった。[S] — [HKUST PDF](https://www.ieda.ust.hk/dfaculty/so/pdf/Ngan-et-al-2010-Ergonomics.pdf)
- **前後判別の手がかり**: スペクトルのディップはピークより重要。スペクトルを先鋭化しても判別性能への効果は小さい。手がかりは特定の帯域に限られず、互いに離れた複数の帯域のどれにでも十分な手がかりがあり得る。[S] — [PMC2814998](https://pmc.ncbi.nlm.nih.gov/articles/PMC2814998)
- **特許（HRTF enhancement）**: コーン・オブ・コンフュージョン全体でスペクトルのコントラストを高め、上下と前後の定位を改善する手法。[S] — [US8428269](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8428269)、[US9173032](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/9173032)
- **飯田一博（千葉工大）**: 耳介の形状が得られれば、正面方向に音像を定位できる個人化 HRTF を生成できることを示した。聴取者が自分で全天空の個人化 HRTF を作れるツールキットも開発した。2024 年度からの課題では、一般利用者向けの Web アプリとデスクトップアプリの開発を目標にしている。[S] — [KAKEN 19K12068 成果報告書](https://kaken.nii.ac.jp/en/file/KAKENHI-PROJECT-19K12068/19K12068seika.pdf)、[KAKEN 24K15052](https://kaken.nii.ac.jp/ja/grant/KAKENHI-PROJECT-24K15052)
- **IPA 未踏の古い資料**: 正面の音を前方に定位させる補正プログラムの試作。「どんな音楽データでも Demo 可能」とあるが、公開音源はない。[S] — [IPA 000005773.pdf](https://www.ipa.go.jp/archive/files/000005773.pdf)

### Inferences
- 補足音声がないので、論文の手法（例: ディップ強調、コーン単位のスペクトルコントラスト強調）は自作レンダラーで実装し、A/B で聴き比べるしかない。その際の比較対象としては、Q3 の MDN デモ（内蔵 HRTF）と 3D Directional Sound Test が使える。
- 飯田研の「一般利用者向け Web アプリ」が公開されれば、日本語で個人化 HRTF を試せる最有力の参照になる可能性がある（公開状況は未確認）。

### Gaps
- So/Ngan の論文や飯田研の論文に、補足音声や試聴ページがあるかは確認できていない（PDF 本文を取得していない）。
- 飯田研の個人化 HRTF ツールキットや Web アプリの公開 URL は見つからなかった。
