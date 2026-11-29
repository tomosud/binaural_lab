# イヤホンで「方向と距離が確実に伝わる」再生の仕組み — 調査レポート

調査日: 2026-11-27 ／ 段階: 調査のみ（実装なし）

**凡例**
- 各主張の後ろに出典リンクを付けた。
- **【未確認】**: 一次資料・信頼できる二次資料で確認できなかったもの。
- **（二次）**: 原著ではなく、引用している論文やレビューで確認したもの。
- **（推論）**: 複数の資料からの筆者の判断で、単一の出典はない。

---

## 0. 結論（先に要点）

1. **最も効くのは「ヘッドトラッキング」と「残響（初期反射＋短い残響尾）」**。個人化HRTFは、仰角と前後判別には効くが、頭外定位（外在化）への上乗せは小さいという報告が多い。
   - Begault, Wenzel & Anderson (2001) が3要因を同じ実験で比べている。
     - 前後の取り違えは、ヘッドトラッキングで約59%から約28%に半減した。
     - 頭外定位は、残響を加えると約2倍になった（二次）。
     - 個人化HRTFは、水平面の音声の定位精度で有意な利点を示さなかった（二次）。
     - 出典: https://ntrs.nasa.gov/citations/20040088419 ／ https://arxiv.org/html/2505.18020 ／ https://escholarship.org/content/qt06c284qd/qt06c284qd_noSplash_7fcaedc03ebafc3fc8b98716cf94031d.pdf
   - Best et al. (2020) の外在化レビューも、「残響」と「頭の動きと矛盾しない手がかり」を重要な検討事項に挙げている。https://pmc.ncbi.nlm.nih.gov/articles/PMC7488874
2. **距離は音量だけでは伝わらない**。
   - 知覚距離は物理距離の圧縮的なべき関数になり、遠い音源は過小評価される。
   - 1〜15 m の範囲では、直接音と残響の比（DRR）が主な手がかりになる。
   - 1 m より近い範囲では、近距離ILD（低域でも両耳の音量差が大きくなる）が効く。
   - 出典: https://pmc.ncbi.nlm.nih.gov/articles/PMC4744263
   - したがって、無響のHRTF畳み込みに距離減衰を足すだけ（Web Audio の PannerNode 相当）では、距離ははっきり伝わらない。
3. **ハイレゾ（96/192 kHz）が定位を良くするという直接の証拠は見つからなかった**。
   - 耳介の手がかりは 4〜16 kHz にあり、44.1/48 kHz の帯域に収まる。
   - 両耳の時間差（ITD）の細かさは、分数遅延（サンプル間の補間）で実現できる。
   - 48 kHz で十分と判断する（推論）。
4. **ブラウザの弱点はヘッドトラッキング**。
   - ヘッドホンのIMU（AirPods など）を読む標準Web APIはない。
   - Webカメラによる顔追跡（MediaPipe）が現実的な代替だが、遅延は【未確認】。
5. **推奨**: まずブラウザで、計測機能付きの最小試作を作る。「HRTF選択＋残響＋DRR距離＋近距離ILD＋Webカメラ頭部追跡」を、それぞれ切り替えて比べられるようにする。頭部追跡の遅延が足りなければネイティブへ移る（§4）。

---

## 1. 理論: 方向と距離を知覚する手がかり

### 1.1 ITD / ILD（両耳間の時間差と音量差）
- **二重説（duplex theory）**: 低域では時間差、高域では音量差が主に効く（Rayleigh 1907）。https://en.wikipedia.org/wiki/Sound_localization
- **ITD の大きさ**: 最大でおよそ 626〜750 µs（耳間距離によって変わる）。https://en.wikipedia.org/wiki/Sound_localization
  - 「0〜約700 µs」という一般的な値と整合するが、権威ある単一の数値は【未確認】。
- **ITD の弁別閾**（Brughera, Dunai & Hartmann 2013, JASA 133(5)）。https://pmc.ncbi.nlm.nih.gov/articles/PMC3663869
  - 700〜1000 Hz 付近で最小の約 10 µs になる。
  - 1 kHz を超えると急に悪化し、1400 Hz では 133 µs。上限は約 1400 Hz。
  - それより高い帯域では、ILD と包絡線の ITD が手がかりになる。
- **ILD**: 主に約 1.5 kHz 以上で使われ、高域では最大 20 dB 程度になる。https://en.wikipedia.org/wiki/Sound_localization
  - 20 dB という数値は教科書の抜粋レベルで、【一部未確認】。
- **混同の円錐（cone of confusion）**: ITD と ILD が同じになる点は円錐状に並ぶ。両耳の差だけでは前後や上下を区別できず、正中面（真正面・真上・真後ろを通る面）で特にあいまいになる。https://isr.umd.edu/Labs/ISL/BAIL/hrtf_review.pdf

### 1.2 HRTF と耳介のスペクトル手がかり
- 仰角の判断には、7 kHz 以上を含む広帯域の音が必要（Blauert、Roffler & Butler 1968）。https://isr.umd.edu/Labs/ISL/BAIL/hrtf_review.pdf
- 正中面の HRTF では、約 7〜8 kHz のノッチ（谷）が仰角とともに高い周波数へ動く。https://isr.umd.edu/Labs/ISL/BAIL/hrtf_review.pdf
- 6 kHz 付近の狭帯域音は「上」、8 kHz 付近は「下」に聞こえやすい（方向決定帯域）。音源が実際にどこにあるかとは関係がない。https://isr.umd.edu/Labs/ISL/BAIL/hrtf_review.pdf
- 最初のピーク P1 と、最初の2つのノッチ N1・N2（いずれも 5 kHz 以上）だけを持つ簡略化 HRTF でも、正中面の定位は本人の HRTF に近かった（Iida et al. 2007、二次）。https://eprints.hud.ac.uk/29720
- **個人差**: ノッチの周波数は人によって違い、耳の寸法から予測しにくい。https://isr.umd.edu/Labs/ISL/BAIL/hrtf_review.pdf
  - 非個人 HRTF では、両耳の差（左右方向の手がかり）は保たれるが、円錐上の位置を決めるスペクトル手がかりが崩れる（Wenzel et al. 1993）。https://ntrs.nasa.gov/citations/19930067961
  - 定量的な予測誤差（0.05〜0.1 oct）は【未確認】（抜粋レベル）。

### 1.3 前後の取り違えと頭内定位が起きる原因
- **個人 HRTF なら自由音場（実際のスピーカー）とほぼ同等**: Wightman & Kistler (1989) は8名で測定し、前後の取り違えがやや増える程度だった。https://scilit.net/publications/fc1e58a9b60b493ca86896d2fecf5224
- **非個人 HRTF**: Wenzel et al. (1993) では16名中多くの被験者で前後・上下の混同が有意に増えた。混同を補正すれば、12名は自由音場並みの精度だった。https://ntrs.nasa.gov/citations/19930067961
  - よく引用される混同率（「自由音場19% → 仮想31%」「14% → 29%」など）は【未確認】。
- **主な原因**（推論。各項の出典は併記）
  1. **非個人のスペクトル手がかり**で、耳介ノッチが合わない。スペクトルを平らにすると音像が頭に近づく（Baumgartner 2017、Best 2020 経由）。https://pmc.ncbi.nlm.nih.gov/articles/PMC7488874
  2. **頭の動きと連動しない**。頭を回しても音像が一緒に回ってしまう。https://doi.org/10.1371/journal.pone.0083068
  3. **無響でレンダリングしている**。残響のある音のほうが外在化しやすい。https://pmc.ncbi.nlm.nih.gov/articles/PMC7488874
  4. **正面と真後ろが最も崩れやすい**。側方の音源はほぼ外在化するが、正面と後方は頭内に定位しやすい（Hendrickx 2017 が多数の研究を引用）。https://doi.org/10.1121/1.4978612
  5. **ヘッドホンの伝達特性（HpTF）**。4〜10 kHz の個人差が耳介の手がかりを歪める（§2.4）。
  6. **再生室との不一致（room divergence）**。仮想の部屋と実際にいる部屋の響きが違うと、外在化が崩れる（§2.3）。

### 1.4 距離の手がかり
主な出典は Kolarik et al. (2016) のレビュー（Atten. Percept. Psychophys. 78:373）。https://pmc.ncbi.nlm.nih.gov/articles/PMC4744263

| 手がかり | 効く範囲 | 要点 |
|---|---|---|
| **音量** | 全範囲（相対的） | 無響では距離が倍になるごとに −6 dB、残響のある部屋では約 −4 dB。弁別閾は基準距離の約 6〜25%。音源の大きさを知らないと絶対距離はわからない。 |
| **DRR**（直接音と残響の比） | 部屋の中、約 1〜15 m | 直接音は倍距離ごとに −6 dB、残響は約 −1 dB しか下がらない。弁別閾は 2〜3 dB（DRR 0〜+10 dB 付近）から 6〜8 dB。**絶対距離の手がかりとして最も重要**。 |
| **高域の減衰**（空気吸収） | 約 15 m 以上 | 1〜15 m では情報にならない。 |
| **近距離 ILD** | 約 1 m 未満 | 側方の音源では、近づくほど低域でも ILD が大きくなる。ITD は距離にほぼ依存しない（Brungart & Rabinowitz 1999）。https://scholar.usuhs.edu/en/publications/auditory-localization-of-nearby-sources-head-related-transfer-fun/ |
| **初期反射** | 部屋の中 | 少数の初期反射でも外在化に十分（Begault 1992、Hendrickx 2017 経由）。https://doi.org/10.1121/1.4978612 |
| **音源への慣れ** | — | ささやき声は近く、叫び声は遠く聞こえる。繰り返し聴くと精度が上がる。 |
| **動的な手がかり** | — | 運動視差や歩行による改善は小さい。 |

- **知覚距離の圧縮**: 知覚距離 r' = k·r^a で近似できる（Zahorik, Brungart & Bronkhorst 2005, Acta Acustica 91(3)）。https://scholar.usuhs.edu/en/publications/auditory-distance-perception-in-humans-a-summary-of-past-and-pres/
  - 指数 a は、84 データセットの平均で **0.54 ± 0.21**（視覚は 0.99）。Anderson & Zahorik 2014 経由で確認した。https://pmc.ncbi.nlm.nih.gov/articles/PMC4188027
  - 「a ≈ 0.39」や「0.15〜0.70」という値は【未確認】。
  - 近い音源は過大に、遠い音源は過小に評価される。距離推定のばらつき（SD）は目標距離の約 1.6 倍で、視覚の約2倍ある。
- **設計上の意味（推論）**: 「伝えたい距離」をそのまま物理パラメータにすると、遠い音ほど近く聞こえてしまう。知覚距離に合わせた補正（逆のべき関数で物理距離を伸ばす、DRR を強めるなど）が必要になる。

### 1.5 頭の動きによる動的な手がかり
- Wallach (1940) は、頭を回したときの ITD と ILD の変化で前後と仰角が決まると提案した（原著未確認、Brimijoin 2013 などで引用）。
- **ヘッドトラッキングの効果**
  - Begault 2001: 前後の取り違えが約59%から約28%に減った。https://arxiv.org/html/2505.18020
  - Wightman & Kistler 1999: 頭を固定すると前後混同が大きく増える。原著は未入手で、Brimijoin 2013 経由の確認。https://doi.org/10.1371/journal.pone.0083068
- **動きの大きさ**（Hendrickx 2017）https://doi.org/10.1121/1.4978612
  - 3° 以下の無意識な小さな動きでは効果がない。
  - 頭を動かす量が十分あると、正面と後方で外在化が約 31〜38% 上がった。側方では上がらなかった。
- 動的な ITD は頑健な前後の手がかりになる。動的な ILD は、自由音場では ±40° 程度の大きな動きが必要だった（Pöntynen & Salminen 2019）。https://doi.org/10.1016/j.heares.2019.03.020

### 1.6 外在化（音が頭の外に聞こえること）
- 定義: 音源が頭の外にあるという知覚。程度の問題で、0か1かではない。知覚距離とは関連するが、別の概念の可能性がある（Best et al. 2020）。https://pmc.ncbi.nlm.nih.gov/articles/PMC7488874
- 統一的な見方: **耳に届く信号が聴き手の予測と一致すると外在化し、予測に反すると頭内に入る**（Best 2020）。
- 主な知見（いずれも Best 2020 経由）
  - Hartmann & Wittenberg 1996: ITD は 1 kHz 以下でのみ寄与し、ILD は全帯域で寄与した。個人 HRTF なら静的なレンダリングでも実音源と区別できないことがある。
  - Hassager 2016: **直接音**のスペクトルを 1 ERB より粗くならすと外在化が落ちる。残響部分をならしても影響は小さい。https://core.ac.uk/download/43257867.pdf
    - 設計上の意味（推論）: 直接音の HRTF は精密に、残響は簡略化してよい。
  - Catic 2015: 両耳で同一（diotic）の残響は外在化を下げる。**正面の音源には、両耳で異なる（両耳間で相関の低い）残響が必要**。
  - 残響の尾は約 80 ms で効果が頭打ちになる（Begault 2001、Catic 2015）。
- **頭部運動**（Brimijoin, Boyd & Akeroyd 2013, PLOS ONE）https://doi.org/10.1371/journal.pone.0083068
  - ヘッドホンで個人 BRIR を使った場合、音源を世界座標に固定すると外在化 65%、頭と一緒に動くと 20% だった。
  - 自由音場でも、正面の音は世界固定 63%、頭部追従 23%。

---

## 2. 実現できる条件: 精度を左右する要因と効き具合

### 2.1 個人化 HRTF と汎用 HRTF
- **Møller et al. 1996**（JAES 44(6)）https://vbn.aau.dk/ws/files/227875250/1996_M_ller_et_al_AES_Journal.pdf
  - 正中面の誤差（前後混同を含む）は、本人録音で **13.0%**、他人録音で **33.8%**。
  - 距離誤差の差はわずかで、15.5% と 16.1% だった。
  - 室内残響を含む録音のため、他人の録音でも頭内定位にはならなかった。
- **Stitt, Picinali & Katz 2019**（Sci. Rep.）https://pmc.ncbi.nlm.nih.gov/articles/PMC6355836
  - 左右方向の平均誤差は、本人 HRTF で 11°、合わない非個人 HRTF で 17〜18°。
- **個人化の手法**
  - **聴取による選択テスト**: Katz & Parseihian 2012 は 46 セットを7個の部分集合に絞った（二次）。https://hal.sorbonne-universite.fr/hal-01780508/document
  - **耳や頭の寸法による照合**: CIPIC には寸法データ（27項目）がある。DTF を周波数方向に伸縮すると個人差が中央値で 15.5% 減る（Middlebrooks 1999）。https://www.ece.ucdavis.edu/cipic/wp-content/uploads/sites/12/2015/04/cipic_WASSAP_2001_143.pdf
  - **3D メッシュからの数値計算**: Mesh2HRTF（BEM 法、SOFA 形式で出力、v1.0.0 は 2023 年）。https://www.oeaw.ac.at/en/ari/outreach/software/mesh2hrtf
    - 「実測と同等の定位成績」という定量結果は【未確認】。
  - **写真・スキャンを使う商用サービス**
    - Apple Personalized Spatial Audio: TrueDepth カメラで耳を撮影し、端末内で処理する。https://support.apple.com/102596
    - Sony 360 Reality Audio: 耳の写真から最適化する。https://www.sony.co.uk/electronics/support/articles/00233341
    - Genelec Aural ID: 360° 動画から SOFA を作る。500 €。https://genelec.com/aural-id-
    - **これらの独立した定量評価は【未確認】**。
  - **機械学習**: 76 研究のサーベイで、効率はよいが、精度は依然として実測の個人 HRTF に劣ると結論されている（Fantini et al. 2025）。https://signalprocessingsociety.org/our-story/news-updates/2026/05/machine-learning-techniques-head-related-transfer-function-individualization-comprehensive-survey
  - **訓練による順応**
    - 耳型を入れて耳の形を変えると仰角定位が崩れるが、数週間で再学習した（Hofman 1998）。https://pubmed.ncbi.nlm.nih.gov/10196533/
    - 12 分の訓練を 10 回行うと、約 15° 改善し、約3か月保持された。ただし個人差が大きく、順応しない人もいた（Stitt 2019）。
- **SOFA 形式（AES69）**
  - HRTF・BRIR・ヘッドホン特性などの交換形式。AES69-2015 → 2020 → 2022（SOFA 2.1）と改訂されている。https://www.sofaconventions.org/mediawiki/index.php/SOFA_(Spatially_Oriented_Format_for_Acoustics)
  - 中身は netCDF-4、つまり HDF5 のファイル。
  - 主な規約（convention）
    - `SimpleFreeFieldHRIR`: HRIR。
    - `SimpleHeadphoneIR`: ヘッドホンのインパルス応答。
    - `SingleRoomSRIR`: 室内応答。
    - 出典: https://sofar.readthedocs.io/en/stable/resources/conventions.html

### 2.2 ヘッドトラッキング（遅延の要件を含む）
- **効果**: 前後の取り違えが半減からほぼ消失し、正面・後方の外在化が大きく改善する（§1.5）。
- **遅延の要件**
  - Brungart et al. 2006（JAES 54(1/2)）: 73 ms を超えると定位誤差が増えた。最も敏感な人は 60〜70 ms で検知した。**60 ms 未満ならほとんどの用途で十分**としている。https://secure.aes.org/forum/pubs/journal/?elib=13665
  - Lindau 2009（DAGA）: 検知閾は**平均 107.6 ms（SD 30.4 ms）**、**最小 53 ms**。64 ms 以下で検知されたのは 3.4% だった。https://pub.dega-akustik.de/NAG_DAGA_2009/data/articles/000377.pdf
    - 「平均 53 ms」と引用されることがあるが誤りで、53 ms は最小値。
  - Android の OEM 要件: 150 ms 以下、姿勢の報告は約 20 ms ごと。https://source.android.com/docs/core/audio/spatial
  - **目標（推論）**: センサーから音までの総遅延を **50〜60 ms 未満**にする。
- **頭部姿勢を取れる環境**
  - **iOS / macOS**: `CMHeadphoneMotionManager` で AirPods などの姿勢を取れる。https://developer.apple.com/documentation/coremotion/cmheadphonemotionmanager
  - **Android 13 以降**: Spatializer にヘッドトラッカーがあるが、一般アプリが生の姿勢値を読めるかは【未確認】（否定寄り）。https://developer.android.com/reference/android/media/Spatializer
  - **Web**: ヘッドホン IMU の標準 API はない。W3C orientation-sensor issue #68 は 2021 年以降動きがない。https://github.com/w3c/orientation-sensor/issues/68
    - DeviceOrientation はスマホ本体のセンサーの値で、ヘッドホンの動きは反映しないと推定される【未確認】。
    - 代替手段:
      - MediaPipe によるWebカメラの顔追跡（実例は §3.7）
      - Web Bluetooth または Web Serial で外付け IMU を読む（推論）
    - **Webカメラ方式の遅延の実測値は【未確認】**。試作で最初に測るべき項目。

### 2.3 室内音響（BRIR・残響）
- 残響を加えると外在化は約2倍になり、残響尾は約 80 ms で頭打ちになる（§0、§1.6）。
- **初期反射だけと後期残響まで加えた場合**: Begault 2001 では、定位に差がなかった（二次）。Angel et al. 2002 では、**床反射1本だけで前後反転が 40% 以上減った**。https://escholarship.org/content/qt06c284qd/qt06c284qd_noSplash_7fcaedc03ebafc3fc8b98716cf94031d.pdf
- **再生室との不一致（room divergence）**: 仮想の部屋と実際の聴取室の響きが食い違うと、外在化が下がる（Werner et al. 2016）。https://pub.dega-akustik.de/DAGA_2017/data/articles/000522.pdf
  - Gil-Carvajal 2016 では、録音した部屋より響く部屋で聴くと、知覚距離が有意に縮んだ。https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5112595/
- 合成残響と実測 BRIR の優劣を定量的に比べた研究は【未確認】。
- **設計上の意味（推論）**
  - 直接音は精密な HRTF で処理する。
  - 初期反射は、鏡像法で数本を HRTF に通す。
  - 後期残響は、両耳間で相関の低い FDN などで 80 ms〜数百 ms 程度にする。
  - 再生室に近い「控えめな部屋」を既定にする。

### 2.4 イヤホン特性の補正（HpTF・EQ）
- HpTF は 4〜10 kHz で個人差が大きく、合わない補正は耳介の手がかりを歪める（Pralong & Carlile 1996）。https://scilit.com/publications/47d4eb8294e35b2f6c01469c88226edb
- 装着し直すたびに特性が変わるため、多数回の測定の平均ではなく、変動の上限を基準にした**ピークを作らない頑健な逆フィルタ**がよい（Masiero & Fels 2011）。https://masiero.fee.unicamp.br/articles/Congress/Masiero,%20Fels_2011_Perceptually%20Robust%20Headphone%20Equalization%20for%20Binaural%20Reproduction.pdf
- **汎用 EQ でも、EQ なしより音色と距離知覚が改善した**（Engel et al. 2019、非個人レンダリングの条件）。https://www.aes.org/e-lib/browse.cfm?elib=20387
- インイヤー型は付け直しによる変動が概ね ±3 dB 以内（耳内型デバイスの例）。https://arxiv.org/pdf/2004.06579
- 次の点は【未確認】:
  - インイヤー型と耳覆い型の比較
  - 外耳道を塞ぐ場合と開放する場合の比較
  - 外音取り込み（acoustic transparency）が外在化に与える影響
- **設計上の意味（推論）**
  - 使う機種の周波数特性を、ダミーヘッドで測ったデータなどから平坦化する。
  - HRTF の測定条件（外耳道入口を塞いで測ったものか）に合わせて補正する。
  - 高域の補正は控えめにする。

### 2.5 視覚との一致
- 音源（スピーカー）が見えると、距離判断が正確になりばらつきも減る（Zahorik 2001、要約経由）。https://www.bohrium.com/paper-details/estimating-sound-source-distance-with-and-without-vision/812375524276961280-5555
- 仮想の部屋が見えると外在化の評価が上がり、映像と音が食い違うと下がる（Werner 2016、Best 2020 経由）。https://pmc.ncbi.nlm.nih.gov/articles/PMC7488874
- ただし、聴覚上の部屋の不一致のほうが、視覚の不一致より効果が大きい（Gil-Carvajal 2016）。
- 腹話術効果（音の方向が見えている物に引き寄せられる）の定量値は、今回は出典を確認していない【未確認】。
- **設計上の意味（推論）**: 試作では「音源の位置を画面に出す条件」と「出さない条件」を分ける。出すと評価が甘くなる。

### 2.6 サンプルレート・ビット深度
- 耳介の手がかりは 4〜16 kHz にあり（Hebrank & Wright 1974）、44.1/48 kHz の再生帯域に収まる。https://scholars.duke.edu/publication/682134
- ITD の弁別閾（約 10 µs）は、44.1 kHz の1サンプル（約 23 µs）より細かい。
  - ただし再生時は、**分数遅延（補間した遅延線）でサンプル周期より細かい ITD を実現できる**。HRIR を「最小位相成分＋遅延」に分けるのが標準的な方法。https://mural.maynoothuniversity.ie/id/eprint/2334/1/VL_Binaural_paper_15.pdf
- 主要な HRTF データベースは 44.1/48 kHz で収録されている（SADIE II には 96 kHz 版もある）。
- **96/192 kHz で定位が改善するという査読済みの直接証拠は見つからなかった**【未確認】。
- ビット深度と定位精度の関係を直接調べた研究は見つからなかった【未確認】。
  - 内部処理を 32bit 浮動小数点で行えば、残響尾や小音量の DRR を表現するのに十分と考える（推論）。
- **結論（推論）**: 定位にとってのボトルネックはサンプルレートではない。48 kHz、内部 float、分数遅延の ITD、HRIR の適切な補間で足りる。

### 2.7 総合: 何をそろえれば、どの程度が期待できるか（推論を含む）

| 構成 | 期待できる定位・外在化 |
|---|---|
| **A.** 汎用 HRTF＋無響＋トラッキングなし（≒ Web Audio PannerNode） | 頭内定位しやすく、特に正面が崩れる。前後・上下の混同が多い（正中面誤差 約34%：Møller 1996）。距離は音量しか手がかりがないため、ほぼ伝わらない。 |
| **B.** A ＋ 初期反射＋両耳間で異なる約 80 ms 以上の残響、DRR による距離表現 | 外在化が約2倍（Begault 2001）。1〜15 m の距離感が出る。前後混同は残る。 |
| **C.** B ＋ ヘッドトラッキング（遅延 60 ms 未満） | 前後の取り違えが半減からほぼ消失。正面の外在化が大きく改善する（世界固定 65% 対 頭部追従 20%）。**費用対効果が最大の追加要素**。 |
| **D.** C ＋ イヤホン EQ（汎用でも可、ピークを作らない） | 音色と距離知覚が改善する。 |
| **E.** D ＋ HRTF の選択テスト（数十セットから聴いて選ぶ）、または訓練 | 仰角と前後がさらに改善する。完全な個人化の一部を安く得られる（推論。選択法の定量効果は【未確認】）。 |
| **F.** D ＋ 個人実測 HRTF / BEM 計算 | 実音源に近づく（正中面誤差 約13%：Møller 1996）。外在化への上乗せは小さいことがある。 |
| ＋ 近距離 ILD（1 m 未満） | 耳元の距離感（ささやきの距離）が出る。 |
| ＋ 視覚の一致・再生室との一致 | 距離のばらつきが減り、外在化が崩れにくくなる。 |
| サンプルレートを 48 → 96 kHz 以上に上げる | 定位改善の証拠なし。 |

**「方向と距離が確実に伝わる」現実的な到達点**は C〜E と考える（推論）。B と C（残響とトラッキング）を飛ばして HRTF の個人化に投資するのは順序が逆。

---

## 3. 既存の実装とデータセット

GitHub の状態は 2026-11-27 に `gh api` で確認した。

### 3.1 Web Audio API
| 項目 | 内容 |
|---|---|
| **PannerNode（HRTF）** | ブラウザ標準。HRTF は IRCAM LISTEN の複数被験者から合成した「Composite」HRTF。 |
| ・Chromium | 44.1 kHz、256 タップに短縮、方位 15° 刻み、仰角 −45〜+90°。https://chromium.googlesource.com/chromium/src/+/refs/heads/main/third_party/blink/renderer/platform/audio/hrtf_elevation.cc ／ https://lists.w3.org/Archives/Public/public-audio/2012OctDec/0338.html |
| ・Firefox | 同じ系譜（`IRC_Composite_C_R0195`）。 |
| ・Safari | 同じ系譜と推定【未確認】。 |
| **限界** | (1) HRTF を差し替えられない。SOFA 対応の要望 v2 #17 はクローズ、#2417 は停滞。https://github.com/WebAudio/web-audio-api-v2/issues/17 ／ https://github.com/WebAudio/web-audio-api/issues/2417 |
| | (2) 距離モデルは音量減衰（linear / inverse / exponential）だけで、DRR・空気吸収・近距離 ILD はない。 |
| | (3) ヘッドトラッキングはない。AudioListener の向きをアプリが自分で更新する必要がある。 |
| | (4) 平均化した HRTF のため、外在化と前後判別が弱い。 |
| **ConvolverNode / AudioWorklet** | 自前の HRIR を使う定石。ConvolverNode を2系統用意してクロスフェードするか、AudioWorklet（＋WASM）で補間・畳み込み・近距離補正を自作する。 |

### 3.2 主要ライブラリ・SDK

| 名称 | 内容 | ライセンス | ブラウザ | 保守状況（2026-11 時点） |
|---|---|---|---|---|
| **Resonance Audio（Web SDK / C++）** | Ambisonics 3次＋SADIE KU100、シューボックス型の部屋モデル。HRTF 差し替えと近距離効果はない。 | Apache-2.0 | ○（Web SDK） | **archived**。Web SDK の最終リリースは v1.0.0（2017）。https://github.com/resonance-audio/resonance-audio-web-sdk |
| **Omnitone** | FOA/HOA（3次まで）→ バイノーラル。SADIE フィルタ、回転 API あり。 | Apache-2.0 | ○ | **v2.0.0（2026-09-30）で再始動**。ESM 対応、CSP の unsafe-eval 不要化。https://github.com/GoogleChrome/omnitone |
| **Steam Audio**（Valve） | 物理ベースの反射・残響、パス計算、Ambisonics。C API で SOFA（SimpleFreeFieldHRIR）を読める。 | Apache-2.0（2024 年に SDK を公開） | 公式 WASM なし【コミュニティ版は未確認】 | 活発。v4.8.1（2026-02）、最終 push 2026-11-20。https://github.com/ValveSoftware/steam-audio |
| **Meta XR Audio SDK** | Oculus Spatializer（v47 で EOL）の後継。Unity / Unreal / FMOD / Wwise / Native 対応。 | Meta の SDK ライセンス【未確認】 | × | 継続。https://developers.meta.com/horizon/documentation/unity/meta-xr-audio-sdk-features/ |
| **Apple**（PHASE / AVAudioEnvironmentNode / Personalized Spatial Audio） | `isListenerHeadTrackingEnabled` で AirPods の頭部追従ができる。entitlement があれば、ユーザーの個人化プロファイルを適用できる。HRTF の生データはアプリに渡されない【未確認】。 | プロプライエタリ（OS 機能） | × | 継続。https://developer.apple.com/documentation/updates/avfaudio.md ／ https://support.apple.com/102596 |
| **Android Spatializer** | API 32 以降、ヘッドトラッカー関連は API 33 以降。HRTF は端末メーカーの実装。 | OS 機能 | × | 継続。https://developer.android.com/reference/android/media/Spatializer |
| **Windows Sonic / ISpatialAudioClient** | オブジェクトベースの API。カスタム HRTF とヘッドトラッキングは不可【未確認】。 | OS 機能 | × | — |
| **3D Tune-In Toolkit** | SOFA 読み込み、近距離 ILD 補正、ITD のカスタマイズ、補聴器シミュレーション。 | **LGPL-3.0**（JS 移植は GPL-3.0） | JS 移植は部分的で古い（2021） | 本体は 2026-09 にコミットあり、最新タグは 2022。https://github.com/3DTune-In/3dti_AudioToolkit |
| **BRT Library**（3DTI の後継、SONICOM） | 3DTI のアルゴリズムを新しい構造で再実装したもの。 | GPL-3.0 | × | **非常に活発**。v3.0.10（2026-10）。https://github.com/GrupoDiana/BRTLibrary |
| **SPARTA / SAF** | VST 群（Binauraliser は SOFA 対応、AmbiBIN は MagLS と OSC による頭部回転）。SAF にも SOFA リーダーがある。 | SPARTA: GPL-3.0。SAF: ISC（コア）＋GPLv2（任意モジュール） | × | SPARTA v1.8.2（2026-01）。https://github.com/leomccormack/SPARTA ／ https://github.com/leomccormack/Spatial_Audio_Framework |
| **IEM Plug-in Suite** | BinauralDecoder（MagLS 系）、RoomEncoder、SceneRotator（ヘッドトラッキング入力）。 | GPL-3.0 | × | v1.16.0（2026-09）。https://git.iem.at/audioplugins/IEMPluginSuite |
| **Anaglyph** | 無料 VST / AU。SOFA 読み込み、頭のサイズによる ITD の個人化、近距離 ILD。 | サイトは CC BY 4.0 と表記、商用条件は【未確認】 | × | v0.9.4b。https://anaglyph.dalembert.upmc.fr |
| **dearVR** | ブランドは 2025 年に終了。主要プラグインは無償配布。 | — | × | 終了。https://help.sennheiser.com/hc/en-us/articles/28365062393874 |

### 3.3 SOFA を扱うライブラリ
| 名称 | 言語 | ライセンス | 状態 |
|---|---|---|---|
| **libmysofa** | C | BSD-3-Clause（GitHub 上の表示は NOASSERTION） | v1.3.5（2026-07）。FFmpeg の sofalizer が利用。公式 WASM は【未確認】。https://github.com/hoene/libmysofa |
| **SOFAtoolbox** | Matlab / Octave | EUPL-1.2 | v2.6.0（2026-08）。https://github.com/sofacoustics/SOFAtoolbox |
| **sofar** | Python | MIT | v1.3.0。AES69-2022 の検証機能あり。https://github.com/pyfar/sofar |
| **h5wasm** | JS / WASM（HDF5） | NIST の許容型ライセンス | v0.10.3（2026-06）。**ブラウザで SOFA を直接読む最有力候補**。https://github.com/usnistgov/h5wasm |
| **jsfive** | 純 JS（HDF5） | パブリックドメイン | v0.4.2（2026-09）。スライス読み出しはできない。https://github.com/usnistgov/jsfive |
| WebSofa | JS | MIT | 2022 年で停止、最小限の機能。https://github.com/CWBudde/WebSofa |

- 「hrtf-js」「sofa-reader」のような定番の JS ライブラリは見つからなかった。
- 実際のブラウザの実例は、HRIR を事前に JSON や独自バイナリへ変換しているものばかりだった。

### 3.4 Ambisonics → バイノーラル
- **MagLS**（Schörkhuber, Zaunschirm & Höldrich, DAGA 2018）が事実上の標準。高域では位相を捨て、振幅だけを最小二乗で合わせる。https://arxiv.org/html/2501.18224v1
- 素朴な方法で正確に再現できる上限周波数は約 620·N Hz（N は次数）で、3次でも約 1.9 kHz まで。MagLS なら3次程度で実用的とされる（知覚評価の数値は【未確認】）。
- Web では Omnitone（3次まで）と **JSAmbisonics**（BSD-3、2026-09 にコミット。SOFA は JSON に変換してから読む）が使える。https://github.com/polarch/JSAmbisonics
- **本テーマへの適否（推論）**: Ambisonics は「回転が安い」（ヘッドトラッキングに向く）。一方で、低い次数では HRTF の細部（耳介ノッチ）がぼけ、仰角と前後の手がかりが弱まる。少数の音源なら、**直接音は HRTF の直接畳み込み、残響は Ambisonics** という分け方が合理的。

### 3.5 HRTF データベース
一覧: https://www.sofaconventions.org/mediawiki/index.php/Files

| DB | 被験者 | fs | 方向数・距離 | ライセンス | 備考 |
|---|---|---|---|---|---|
| **SADIE II**（York） | 20（KU100、KEMAR、人 18） | 44.1 / 48 / 96k | KU100 は 8802 点、1.2 m | **Apache-2.0** | 高密度、ライセンスが最も扱いやすい。 |
| **HUTUBS**（TU Berlin） | 96（3D 頭部メッシュ、寸法、HpTF 付き） | 44.1k | 440 点、1.47 m | **CC BY 4.0** | 選択テストやメッシュ研究に向く。 |
| **RIEC**（東北大） | 105（日本人中心） | 48k【未確認】 | 865 方向、1.5 m【未確認】 | 研究は無償、**商用は事前許可が必要**、改変データの再配布は不可 | **日本人の聴き手の選択候補として有力**。 |
| **CIPIC**（UC Davis） | 45（KEMAR を含む） | 44.1k | 1250 方向、1 m | 用途を問わず利用可（商用時は通知を要請） | 元のサイトは消滅し、SOFA 版が残っている。 |
| **ARI**（オーストリア） | 250 超 | 48k【未確認】 | 1550 方向 | CC BY-SA 3.0（継承条項あり、現行条件は要確認） | |
| **IRCAM LISTEN** | 51 | 44.1k | 187 方向 | 用途を問わず利用可、謝辞を要請 | ブラウザ内蔵 HRTF の元データ。 |
| **SONICOM** | 実測 300 名＋合成 200 名分（2025 年の拡張版）、3D スキャン・HpTF 付き | 48k | 793 方向【未確認】 | CC BY 4.0 と MIT の記述が食い違う【要確認】 | 最新・最大規模。 |
| MIT KEMAR | 1 | 44.1k | 710 方向、1.4 m | 引用すれば制限なし | 古典的なデータ。 |
| 3D3A / ITA / FABIAN / Meta SS2 | — | — | — | 【未確認】 | |

**近距離（距離依存）HRTF**
- **TH Köln KU100 近距離 HRIR**（0.25〜1.5 m、CC BY 4.0、SOFA あり）。https://zenodo.org/records/4297951
  - 近距離 ILD を実データで扱える数少ない公開データ。
- PKU-IOA（KEMAR、0.2〜1.6 m）と SCUT（0.2〜1.0 m）は、ライセンスが【未確認】。

### 3.6 ブラウザで「SOFA 読み込み＋Webカメラ頭部追跡」をする実例
- **両方を満たす完成例は見つからなかった**。
- 部分的な例
  - Mach1 web player（MediaPipe FaceMesh、ジッター除去フィルタ付き）。https://github.com/Mach1Studios/m1-web-spatialaudioplayer
  - lrAudioM1（SADIE II と MIT KEMAR を事前に変換し、MediaPipe FaceLandmarker で追跡）。https://github.com/MMD-Marcelo/lrAudioM1
  - WHAM（Univ. of Derby、Webカメラで頭部追跡する Ambisonics）。https://www.ioa.org.uk/system/files/proceedings/13._dring._rs2020.pdf
- どれも小規模で、ライセンス表記がないものもある。参考にはなるが、依存先には向かない。

---

## 4. 推奨構成と最初の試作

### 4.1 基本方針（推論）
1. **評価できる仕組みを最初に作る**。「方向と距離が確実に伝わる」かどうかは主観でぶれるので、試作自体に聴取テストを組み込み、次の4つを記録する。
   - 前後の取り違え率
   - 方位誤差
   - 距離の回答
   - 外在化の評価（0〜3 段階など）
2. **効く順に積む**。順番は「残響・DRR」→「ヘッドトラッキング」→「EQ」→「HRTF の選択」→「個人化」（§2.7）。
3. **48 kHz・float で十分**。ハイレゾ化はしない（§2.6）。前の DTM プロジェクトのハイレゾ用エンジンを流用する必要はない。
4. **直接音の HRTF は精密に、残響は簡略に**（Hassager 2016）。

### 4.2 Web とネイティブの判断
| 観点 | Web（Chromium） | ネイティブ |
|---|---|---|
| 試作の速さ・配布 | ◎ | △ |
| 任意の HRTF（SOFA） | ○（h5wasm＋AudioWorklet、または ConvolverNode） | ◎（libmysofa、Steam Audio、BRT） |
| ヘッドトラッキング | △ Webカメラ（遅延【未確認】）か、外付け IMU を Web Serial / Bluetooth で読む | ◎ iOS＋AirPods（`CMHeadphoneMotionManager`） |
| 音声処理の遅延・安定性 | ○ | ◎ |

**推奨**
- まず **Web で試作**し、Webカメラによる頭部追跡の「動いてから音が変わるまで」の遅延を実測する。
- 60 ms を超えて改善できない場合は、トラッキングだけ外付け IMU にするか、ネイティブへ移る。
- ネイティブで、Apple の個人化プロファイルを使わずに自前の HRTF を使う場合は、自前のレンダラーと `CMHeadphoneMotionManager` を組み合わせる。
- ユーザーの開発環境は Windows なので、iOS 開発には Mac が必要になる点に注意。

### 4.3 最初に作る最小の試作（案）
**目的**: 構成 A〜E（§2.7）を、同じ音源・同じ聴き手で切り替えて比べ、どこで「伝わる」ようになるかを数値で確かめる。

- **音源**: モノラル1つ。広帯域ノイズのバースト、音声、クリック列を切り替えられるようにする。
- **レンダラー**（AudioWorklet）
  - 直接音: SOFA から読んだ HRIR を最近傍方向または補間で選んで畳み込む。ITD は分数遅延で扱う。
  - 初期反射: 鏡像法でシューボックス型の部屋の1次反射（約6本）を求め、それぞれ HRTF に通す。
  - 後期残響: 両耳間で相関の低い FDN、RT は 0.3〜0.6 s 程度。DRR が距離に応じて変わるようにする。
  - 距離: 直接音は 1/r、残響の量はほぼ一定にする（DRR の手がかり）。
  - 1 m 未満は近距離 ILD を付ける。TH Köln の近距離 KU100 データを使うか、球頭モデルで近似する。
  - 15 m 以上は空気吸収（ローパス）を付ける。
- **HRTF 候補**: SADIE II（KU100 / KEMAR）、HUTUBS から数名、RIEC から数名。研究・個人利用の範囲で使う。
  - まず **A/B 選択テスト**で自分に合うものを選ぶ。例: 正中面を周回する音で「前後・上下がはっきりわかるもの」を選ぶ。
- **頭部追跡**: MediaPipe FaceLandmarker で yaw と pitch を取り、平滑化して AudioListener の回転に反映する。
  - 遅延の実測: 頭を素早く振る映像の時刻と、音の変化の時刻をループバック録音して突き合わせる。
- **イヤホン EQ**: 使う機種の公開測定データから、ピークを作らない控えめな補正をかける（オン／オフ切り替え）。
- **切り替えスイッチ**: HRTF セット／残響（なし・初期反射のみ・全部）／トラッキングのオン・オフ／EQ のオン・オフ／視覚表示のオン・オフ。
- **聴取テスト画面**: 真上から見た図をクリックして方向と距離を回答し、外在化を段階で評価する。結果は CSV で保存する。
- **意図的にやらないこと**: ハイレゾ化、多数の音源、Ambisonics（試作段階では不要）、個人 HRTF の測定。

**完了の目安**
- 構成 C 以上で、前後の取り違えが 10% 程度以下になること。
- 1 m / 3 m / 10 m を区別して回答できること。
- （推論による目標値で、出典に基づく基準ではない）

---

## 付録: 主な未確認点
- Begault 2001 の原著の条件別の数値（有料のため二次資料経由）。
- Wenzel 1993 の具体的な混同率。
- Werner 2016 の数値。
- 写真・スキャンによる個人化サービス（Apple / Sony / Genelec）の独立した定量評価。
- HRTF の選択テストがどれだけ定位を改善するかの定量値。
- インイヤー型と耳覆い型の比較、外耳道を塞ぐ場合と開放する場合、外音取り込みが外在化に与える影響。
- Webカメラによる頭部追跡の遅延の実測値。
- Android で一般アプリがヘッドホンの姿勢を取れるか。
- Safari の内蔵 HRTF の出所。
- 一部データベース（ARI、RIEC、SONICOM、3D3A、ITA など）の fs、方向数、ライセンス。
- 96/192 kHz やビット深度が定位に効くかの直接証拠（見つからなかった）。
