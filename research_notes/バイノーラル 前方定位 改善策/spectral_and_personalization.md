# 前方定位の強化と前後誤判定の低減：HRTFスペクトル（耳介手がかり）操作とパーソナライズ

対象システム：SADIE II KU100（最小位相＋分数遅延ITD）、初期反射＋FDN、近距離ILD、ヘッドトラッキング、前方向の仰角オフセットスライダー。
以下は「HRTFスペクトルそのものに作用する手法」に絞ったメモ。数値は一次資料を直接読めたものを優先し、検索スニペットのみで確認したものは **[未検証: snippet]** と明記する。

---

## Q1. Blauertの「方向決定帯域」(directional bands) と、その帯域EQで前方へ寄せる研究

### Takeaway
Blauert (1969) の帯域は「前：約280–560 Hz と 2.9–5.8 kHz」「後：約720–1,800 Hz と 10.3–14.9 kHz」「上：約8 kHz」。ヘッドホン＋非個人HRTF（MIT KEMAR）でこれらの帯域を ±12 dB 操作した So et al. (2011) では、前後誤判定が 45–69% 減、定位誤差が最大約70%減。正面(0°)では「band1・3・6 を +12 dB」または「band5（10.3–14.9 kHz）を −12 dB」で誤差が平均71%減った。実装は前方方向に限ってブレンドするピーキング/シェルフEQだけなので容易。ただし音色の副作用は大きい。

### Cited Findings
- Blauert (1969, Acustica "Sound localization in the median plane") は前後のスピーカーから1/3オクターブ雑音（125 Hz〜16 kHz）を提示した。**280–560 Hz と 2,900–5,800 Hz** にエネルギーがある音は前方に、**720–1,800 Hz と 10,300–14,900 Hz** にある音は後方に知覚されやすかった（So et al. 2011 によるBlauertの要約）— [So et al. 2011 (Human Factors), preprint PDF](https://www.ieda.ust.hk/dfaculty/so/pdf/So-et-al-2011-HumanFactors.pdf)
- 約8 kHz を中心とする1/3オクターブ雑音は頭上に知覚される（「上」の方向決定帯域）。6–10 kHz は前後よりも仰角に関わるとされる — [So et al. 2011](https://www.ieda.ust.hk/dfaculty/so/pdf/So-et-al-2011-HumanFactors.pdf); [Rajendran & Gamper 2019, JASA-EL 145(3) EL222](https://microsoft.com/en-us/research/uploads/prod/2019/03/DAFx_JASAEL_pdf_archiveJASMANvol_145iss_3EL222_1.pdf)
- Myers (1989, 米国特許) は帯域を A 200–682 Hz、B 682–2,069 Hz、C 2,069–6,279 Hz、D 6,279–22,050 Hz に分けた。A・C を増幅し B・D を減衰させると前方に寄る、と主張した。新しい実験データは含まない — [So et al. 2011](https://www.ieda.ust.hk/dfaculty/so/pdf/So-et-al-2011-HumanFactors.pdf)
- Tan & Gan (1998) は帯域を A 225–680 Hz、B 680–2,000 Hz、C 2,000–6,300 Hz、D 6,300–10,900 Hz、E 10,900–22,000 Hz の5つに分けた。前方強調では A・C・E を +12 dB、B・D を −12 dB とした。10人の評価で、前後誤判定を起こした人数が8人から4人に減った。統計解析は報告されていない — [So et al. 2011](https://www.ieda.ust.hk/dfaculty/so/pdf/So-et-al-2011-HumanFactors.pdf)
- **So, Leung, Horner, Braasch, Leung (2011, Human Factors)** の設定：MIT KEMAR HRTF、Sennheiser HD545、32名、方向は 0/45/135/180/225/315°（水平面）。本文の帯域定義は band1 170–680 Hz、band2 680–2,400 Hz、band3 2,400–6,300 Hz、band4 6,300–10,300 Hz、band5 10,300–14,900 Hz、band6 14,900–22,000 Hz（アブストラクトでは境界値が少し異なる）。操作量は 0/12/18 dB — [So et al. 2011](https://www.ieda.ust.hk/dfaculty/so/pdf/So-et-al-2011-HumanFactors.pdf)
  - 12 dB と 18 dB はどちらも定位誤差と前後誤判定を有意に減らした（p<0.01）。12 dB と 18 dB の間に有意差はなく、12 dB を推奨している。
  - 45/135/180/225° では、band2 と band5 の 12 dB 操作で前後誤判定が平均 **45–69% 減**。180° では band1–3 の 12 dB 操作で中央値誤差が約70%減。条件全体では中央値誤差が平均51%減。
  - **正面 0°**：band1・3・6 の **+12 dB 増幅**、および band5 の **−12 dB 減衰**で定位精度が上がり、誤差は平均 **71% 減**。
  - 45°（前方斜め）では、170–680 Hz・2.4–6.3 kHz・14.9–22 kHz の +12 dB、または 680–2,400 Hz・10.3–14.9 kHz の −12 dB が有効。誤差は最大54%減、前後誤判定は最大45%減。
  - band4（6.3–10.3 kHz）の操作は有意な改善を生まなかった。band2 の減衰も、Myers / Tan & Gan の主張に反して効果がなかった。
  - band5（10.3–14.9 kHz）の増幅は後方へ寄せた。これは Blauert および Hebrank & Wright の結果と一致する。
  - 0°/180° では一部の参加者に頭内定位が起き、欠損として扱われた（6,912点中186点）。音質への副作用は評価していない（著者自身が今後の課題としている）。
- 反対の知見もある：Hebrank & Wright (1974) は 3.8 kHz 以下を除去しても前後知覚は変わらないと報告した。Musicant & Butler (1983) も 1 kHz 以下は重要でないとした。Bronkhorst (1995, ヘッドホン) は 9 kHz 超は方向に影響しないとした — [So et al. 2011 のレビュー部](https://www.ieda.ust.hk/dfaculty/so/pdf/So-et-al-2011-HumanFactors.pdf)
- Iida らは方向決定帯域に大きな個人差があることを報告している（"Individual differences in directional bands in median plane localization"）**[未検証: タイトル・概要のみ]** — [ResearchGate](https://www.researchgate.net/publication/238946662_Individual_differences_in_directional_bands_in_median_plane_localization); "Directional bands revisited" — [ResearchGate](https://www.researchgate.net/publication/283736466_Directional_bands_revisited); Iida 著書の第6章 "Directional Band and Spectral Cue" — [Springer](https://link.springer.com/content/pdf/10.1007/978-981-13-9745-5_6.pdf)（本文は未取得）

### Inferences
- 実装案：前方方向（|az|<約60°、仰角が水平付近）の HRIR にだけ、追加の固定 biquad 群をかける。例：+6〜12 dB @ 約400 Hz（low-shelf/peak）、+6〜12 dB @ 約4 kHz（peak, Q≈1）、−6〜12 dB @ 約12 kHz（peak, Q≈1.5）。重みは方向の関数として前方で最大、側方で0にクロスフェードする。HRIR は事前計算済みなので、オフライン（ロード時）に畳み込んでおけば実行時コストはゼロ。
- 12 dB は音色の変化がかなり大きい。音楽用途では 3〜6 dB から始め、スライダー（「前方強調」）で調整できるようにするのが妥当。ここは推測で、3–6 dB での効果量のデータは見つかっていない。
- So et al. は KEMAR と単一ヘッドホンでの結果なので、KU100（SADIE II）でも同じ帯域が効くかは保証されない。

### Gaps
- Blauert 1969 原著の正確な帯域境界と応答率の表は取得できなかった（二次資料の値）。
- 12 dB 未満（3–6 dB）の操作量での効果量のデータは見つからなかった。
- 前方強調 EQ による音質劣化の定量データ（MUSHRA など）は見つからなかった。

---

## Q2. スペクトル手がかりの強調・誇張（前後差の強調、スペクトルコントラスト強調）

### Takeaway
最も体系的なのは Brungart & Romigh の「混同円錐内スペクトル強調」（WASPAA 2009／米国特許 8,428,269）。同じ混同円錐上の平均スペクトルからの偏差（intraconic 成分）を α>100% 倍に拡大する手法で、垂直定位誤差が最大33%減、左右精度は劣化しない [特許要約経由]。一方で Zhang & Hartmann (2010) は、ピーク・ディップの単純なコントラスト強調（sharpening）はほぼ効果がなく、ディップの「周波数位置」が重要だと示した。

### Cited Findings
- Brungart & Romigh, "Spectral HRTF enhancement for improved vertical-polar auditory localization," IEEE WASPAA 2009, pp. 305–308。個人HRTFでも非個人HRTFでも垂直・極方向の定位精度が大きく改善し、左右方向には悪影響がない — [USUHS Scholar](https://scholar.usuhs.edu/en/publications/spectral-hrtf-enhancement-for-improved-vertical-polar-auditory-lo/)
- 特許 US 8,428,269（Brungart & Romigh、米空軍）では、強調パラメータ α を 100% より大きくすると、混同円錐上の任意の2点間でスペクトルコントラストが上がる。試験では垂直定位誤差が最大33%減と報告されている **[未検証: 検索要約経由。特許原文は画像PDFで読めなかった]** — [Google Patents US8428269](https://patents.google.com/patent/US8428269); [Justia](https://patents.justia.com/patent/8428269); 関連特許 [US9173032](https://patents.justia.com/patent/9173032)
- Romigh & Simpson (2014, Frontiers in Neuroscience 8:370) は HRTF を平均・側方・混同円錐内（intraconic）・ITD の成分に分解した。KEMAR と各自の HRTF の成分を入れ替えた結果（9名、250 ms 雑音）：intraconic 成分が個人のものなら前後反転は約10%、KEMAR のものなら約20%。全角度誤差は個人HRTFで約15°、intraconic だけ KEMAR にすると約25°、すべて KEMAR で約28°。他の成分を入れ替えても側方誤差の変化は1–2°以下だった。個人化に必要な情報は「ほぼ intraconic スペクトルだけ」に含まれる — [PMC4249451](https://pmc.ncbi.nlm.nih.gov/articles/PMC4249451/)
- Zhang & Hartmann (2010, Hearing Research 260:30) の結果：
  - 前後手がかりは特定の1/3〜2/3オクターブ帯に限定されず、複数の離れた帯域のどれかに十分な手がかりがあることが多い。
  - ディップを保存しピークを除くと成績は高いまま、逆にディップを除くと低下した（ディップの方が重要）。
  - ピークとディップのコントラストを強調しても成績はほとんど変わらず、ディップの「大きさ」より「周波数」が重要と示唆される。
  - 4 kHz 以下の情報だけで80%超の正答率を出す聴取者がいる一方、約14 kHz までの情報を必要とする聴取者もいた（個人差が大きい）。
  - 単耳スペクトルだけでも、両耳スペクトルレベル差だけでも不十分だった。
  — [PMC2814998](https://pmc.ncbi.nlm.nih.gov/articles/PMC2814998/)
- So et al. (2011) と Tan & Gan (1998) は帯域ゲイン方式で、数値は Q1 を参照 — [So et al. 2011](https://www.ieda.ust.hk/dfaculty/so/pdf/So-et-al-2011-HumanFactors.pdf)
- Northwestern Polytechnical Univ. には ITD を修正して前後混同を減らす論文がある **[未検証: タイトルのみ]** — [NWPU "3D sound effect enhancement of front and back"](https://pure.nwpu.edu.cn/en/publications/3d-sound-effect-enhancement-of-front-and-back/)
- 胴体による影（torso shadowing）の手がかりは耳の高さより下で強く、前後誤判定の低減に寄与する（Q5 参照）— [Fraunhofer publica](https://publica.fraunhofer.de/entities/publication/4dc2b2f6-1e93-42a9-a7bf-e76399748a7b)

### Inferences
- 実装案（Brungart & Romigh 型）：SADIE II KU100 の全方向 HRIR について、dB 振幅スペクトルを方向ごとに計算する。各方向の lateral angle（混同円錐）で同じ円錐上の平均スペクトル M(f, lat) を求め、H'(f) = M + α·(H − M)（α≈1.5〜2）とする。そのうえで最小位相化し、既存の ITD を付け直す。すべてロード時の前処理で済み、実行時の追加コストはない。手元にすでに最小位相化と ITD のパイプラインがあるので、比較的やりやすい（中程度の難易度）。
- Zhang & Hartmann の「sharpening は効かない」は、個人実測HRTFを使ったスピーカー疑似実験での結果。非個人HRTFで円錐内の差を拡大する Brungart & Romigh の手法とは目的が異なるので、矛盾ではないと解釈できる（推測）。
- 前方専用の簡易版としては、「前方 HRTF と、それに対応する後方（鏡像）HRTF の差分スペクトル D = H_front − H_back を α 倍して前方に足す」差分フィルタ方式が考えられる。文献で直接の効果量は見つかっていない（推測）。

### Gaps
- WASPAA 2009 論文本体の α の値と、前後反転率の数値は取得できなかった。
- Kahana、Ramos らの「front-back enhancement」に関する一次数値は今回は見つからなかった。
- 補聴器分野の前後識別強調（指向性マイクによる耳介効果の再現など）は調べていない。

---

## Q3. 飯田一博（千葉工大）の N1/N2/P1 パラメトリックHRTFモデルと耳介形状からの推定

### Takeaway
Iida et al. (2007, Applied Acoustics 68:835–850) は、4 kHz 以上のピークとノッチを「周波数・レベル・鋭さ」でパラメトリックに再合成した。N1・N2（最低次の2つのノッチ）と P1（約4 kHz のピーク）だけで、前方と後方では実測HRTFとほぼ同等の正中面定位が得られる。P1 は仰角にあまり依存せず、聴覚は P1 を基準にして N1/N2 を解析していると考えられる。N1/N2 は耳介寸法から重回帰で推定でき、推定値に最も近い N1/N2 を持つ HRTF を DB から選ぶ「best-matching HRTF」で、前後については本人HRTFと同等の結果が出ている（JASA 2014, 136(1):317–333）。

### Cited Findings
- 4 kHz 以上のピーク・ノッチを周波数・レベル・鋭さで表したパラメトリックHRTFを使った。N1・N2・P1 だけで再合成すると、実測HRTFとほぼ同じ定位精度になる — [Iida et al. 2007, Applied Acoustics, ResearchGate](https://www.researchgate.net/publication/311956659_Median_plane_localization_using_a_parametric_model_of_the_head-related_transfer_function_based_on_spectral_cues)（掲載情報 Vol.68 No.8 pp.835–850 は [Hisatsune & Akagi 2013 の参考文献](https://dspace.jaist.ac.jp/dspace/bitstream/10119/11511/1/NCSP2013_Hisatsune.pdf) で確認）
- 「約4 kHz の第1ピーク P1 と、最低周波数の2つのノッチ N1・N2」から成るモデルは、前方と後方で実測HRTFと同等の性能を示す。一方、上方の角度では有意に劣る。N1N2P1 に P2（第2耳介共鳴）を加えると、上半正中面でも実測と同等になる（Iida & Ishii 2018, Applied Acoustics 129:239–247）**[一部未検証: アブストラクト snippet]** — [ScienceDirect](https://www.sciencedirect.com/science/article/abs/pii/S0003682X17302463); [Iida lab PDF](https://www.iida-lab.it-chiba.ac.jp/literature/Research.Papers/21.Effects%20of%20adding%20a%20spectral%20peak%20generated%20by%20the%20second%20pinna%20resonance%20to%20a%20parametric%20model%20of%20head-related%20transfer%20functions%20on%20upper%20median%20plane%20sound%20localization.pdf)
- N1・N2 の周波数は仰角に強く依存するが、P1 はほとんど依存しない。聴覚は P1 を N1/N2 解析の参照情報として使っている可能性がある **[snippet]** — [Roles of spectral peaks and notches… (ResearchGate)](https://www.researchgate.net/publication/310756831_Roles_of_spectral_peaks_and_notches_in_the_head-related_transfer_functions_in_the_upper_median_plane_for_vertical_localization)
- Iida, Ishii, Nishioka, "Personalization of head-related transfer functions in the median plane based on the anthropometry of the listener's pinnae," JASA 136(1):317–333, 2014, DOI 10.1121/1.4880856 — [Wikidata Q50651114](https://www.wikidata.org/wiki/Q50651114)
  - N1 と相関する寸法は耳介腔（cavity）の幅・長さ・深さと耳介の傾き。N2 と相関するのは耳介腔の長さと深さ **[snippet]** — [Iida lab PDF](https://www.iida-lab.it-chiba.ac.jp/literature/Research.Papers/19.Personalization%20of%20head-related%20transfer%20functions%20in%20the%20median%20plane%20based%20on%20the%20anthropometry%20of%20the%20listener's%20pinnae.pdf)
  - 同じ研究の IEICE 技報版（EA2014-1）：推定 N1/N2 に最も近い HRTF を DB から選ぶ best-matching 方式で、上半正中面の4名の試験を行った。前方と後方では4名全員で本人HRTFとほぼ同等の性能だった **[snippet]** — [IEICE 技報 EA2014-1](https://ken.ieice.org/ken/paper/20140417VBmA/eng/)
  - 他人の HRTF を使うと、前後誤判定と仰角知覚の誤りがしばしば起きる — 同上 [Iida lab PDF](https://www.iida-lab.it-chiba.ac.jp/literature/Research.Papers/19.Personalization%20of%20head-related%20transfer%20functions%20in%20the%20median%20plane%20based%20on%20the%20anthropometry%20of%20the%20listener's%20pinnae.pdf)
- 耳介寸法からノッチ周波数ビンの「カテゴリ」を推定した続報では、前方・後方の正解率が74.3–83.1% **[snippet、掲載誌未確認]** — [Iida lab PDF No.25](https://www.iida-lab.it-chiba.ac.jp/literature/Research.Papers/25.Estimation%20of%20the%20category%20of%20notch%20frequency%20bins%20of%20the%20individual%20head-related%20transfer%20functions%20using%20the%20anthropometry%20of%20the%20listener%E2%80%99s%20pinnae.pdf)
- P1 の周波数と振幅を耳介寸法から推定する研究もある — [ResearchGate](https://www.researchgate.net/publication/272518382_Frequency_and_amplitude_estimation_of_the_first_peak_of_head-related_transfer_functions_from_individual_pinna_anthropometry)
- **Hisatsune & Akagi (JAIST, NCSP'13, pp.161–164)**：東北大の114名分の HRTF DB を分析した。P1 の個人差は約1 kHz、N1/N2 の個人差は約4–6 kHz。P1 は仰角が変わってもほぼ一定。N1 は 0→120° で上昇し、その後 180° に向けて低下する。N2 は 0→120° で上昇し、その後の変化は小さい。聴取実験（STAX SR-404、8名中5名が完遂）で各自の best HRTF を選んだ結果、**P1 と N1 の許容範囲は狭く、N2 は厳密でなくてよい**、N1 と N2 は仰角に対して連動して変化する — [JAIST repository PDF](https://dspace.jaist.ac.jp/dspace/bitstream/10119/11511/1/NCSP2013_Hisatsune.pdf)
- 正面の非仰角音源で、ノッチの深さ（magnitude）を操作すると前後誤判定が増えた（Clarke & Lee）**[snippet]** — [Huddersfield eprints 29720](https://eprints.hud.ac.uk/29720)
- 利用者が N 個のノッチ周波数を調整できるパラメトリックHRTF型の音像定位装置の特許がある（US 8,934,651）**[未検証: 内容は検索要約のみ]** — [Google Patents US8934651](https://patents.google.com/patent/US8934651)
- 関連研究として、Middlebrooks (1999) は HRTF/DTF を周波数軸で一律にスケーリングして個人差を減らした（JASA 106(3) 1480–1492）。被験者ペア間のスペクトル差は中央値で15.5%減、最適スケール係数は中央値1.061、最大1.38。定位成績の改善を扱った姉妹論文は JASA 106(3) 1493–1510 で、その数値は未取得 — [Bohrium 要約](https://www.bohrium.com/paper-details/individual-differences-in-external-ear-transfer-functions-reduced-by-scaling-in-frequency/812782955607883776-582); [Sydney CEL morph paper](https://cel.eng.sydney.edu.au/wp-content/uploads/2019/01/morph_icmip00.pdf)

### Inferences
- 実装案A（最も簡単）：Middlebrooks 型の周波数スケーリング。HRIR の振幅スペクトルを f → f/k で再サンプリングし（k≈0.9〜1.15 をスライダーにする）、最小位相化する。全方向一括のロード時処理で済む。N1/N2/P1 をまとめて動かす簡易パーソナライズになる。
- 実装案B（飯田型）：KU100 の前方（0°）HRTF から N1/N2/P1 を検出する（最初の 1–2 ms を FFT するのが推奨で、Hisatsune が採用）。次に「N1 のみを ±オクターブ単位でシフトする」パラメトリック補正を作る。具体的には、既存ノッチを打ち消すピーク（逆フィルタ）と新しい位置のノッチを biquad で掛ける。Hisatsune の結果から、調整は P1 と N1 が優先で、N2 は粗くてよい。
- 実装案C（聴取ベースのチューニング UI）：ユーザーが「正面にもっとも聞こえる」N1 周波数をスライダーで選ぶ。仰角ごとの N1 曲線（0→120° で上昇）を同じオフセットで平行移動させ、全方向に一貫して適用する。
- 耳写真からの推定（JASA 2014 の回帰）は回帰係数が手に入らず、実装は難しい。カメラ画像から耳介腔の寸法を mm 単位で測るのも、MediaPipe の顔メッシュでは精度的に厳しいと推測する。

### Gaps
- JASA 2014 の重回帰式の係数、P1 の扱い、定位成績の数値表は本文が取得できず未確認（Iida lab サイトは証明書エラーで取得不可）。
- 飯田モデルの公開実装（コードや MATLAB）は見つからなかった。
- Iida 著書（Springer 2019）の該当章は本文にアクセスできなかった。

---

## Q4. 非個人HRTFの「前方音源が上に上がる」バイアスと補正

### Takeaway
KU100 などの非個人HRTFでは、前方の正中面で音像が上方へ偏るという報告がある（Acta Acustica 2025, [snippet]）。動的レンダリングでも残る。スペクトル補正については、Rajendran & Gamper (2019, JASA-EL) が明確な効果量を出している。**約7 kHz のノッチ（Q=6, −10 dB）は15名全員で知覚を下方へ、8 kHz のピーク（Q=6, +10 dB）は上方へ偏らせた**（p<0.001）。また 2–10 kHz のエネルギーが知覚仰角と強く相関した（白色雑音で R=0.84）。したがって前方の「浮き上がり」には、前方 HRTF の 7–8 kHz 帯を削る（7 kHz ノッチ／8 kHz 付近のピーク低減）のが最も直接的な根拠のある手段。

### Cited Findings
- 前方の垂直面では、非個人バイノーラル条件で静的・動的レンダリングとも上方バイアスがあり、KU100 の手がかりが前方音源の定位を上方に偏らせると著者らは示唆している。前方の垂直方向の不確かさとバイアスは頭部追従ありでも残った。個人BRIR条件ではこのバイアスは見られなかった **[snippet。本文は403で取得不可。著者名は未確認]** — [Acta Acustica 2025, "Effect of HRTFs and head motion on auditory-visual localization in real and virtual studio environments", doi:10.1051/aacus/2025005](https://acta-acustica.edpsciences.org/articles/aacus/full_html/2025/01/aacus240090/aacus240090.html)
- 非個人HRTF（KU100 など）は大きな仰角バイアス（SD≈20–25°）を生む **[snippet]** — [ResearchGate: Localization of real and virtual sound sources in a real room](https://www.researchgate.net/publication/375519393_Localization_of_real_and_virtual_sound_sources_in_a_real_room_effect_of_auditory_and_visual_cues)
- **Rajendran & Gamper 2019** の設定：JASA-EL 145(3) EL222–EL228、15名、AKG K702、ダミーヘッドの汎用HRTF（SH補間）＋初期反射と残響、ヘッドトラッキングなし、lateral 45°、polar −45/0/+45°の3択課題 — [PDF](https://microsoft.com/en-us/research/uploads/prod/2019/03/DAFx_JASAEL_pdf_archiveJASMANvol_145iss_3EL222_1.pdf)
  - 対照条件（エフェクトなし）自体にわずかな上方バイアスがあった。
  - 8 kHz ピーク（CF 8 kHz, Q 6, +10 dB）は有意に上方へ偏らせた。7 kHz ノッチ（CF 7 kHz, Q 6, −10 dB）と水平ブラー（±8° lateral の IR を平均）は有意に下方へ偏らせた（p<0.001, Bonferroni 補正）。この3つの偏りの向きは全被験者で一致した。
  - 正答率が対照より有意に上がったのは垂直ブラー（±8° polar の IR を時間領域で平均）だけ（p<0.005）。
  - 仰角ごとに最良のエフェクトを組み合わせると、中央値正答率が34%から51%に上がった。0°（水平）で最良だったのは 7 kHz ノッチ。
  - 試行ごとの 2–10 kHz の合計エネルギーと知覚仰角の相関は、白色雑音で R=0.84。正答した UP 試行と、誤答した DN 試行では、この帯域のエネルギーが高かった。
  - 13 kHz ノッチ、床反射、オフセット耳は有意な効果を示さなかった（明示的な有意差の記載なし）。
- Bloom (1977)：耳介ノッチの中心周波数が知覚仰角と対応する（ノッチ周波数が低いほど低い仰角）— Rajendran & Gamper 2019 の引用による（[PDF](https://microsoft.com/en-us/research/uploads/prod/2019/03/DAFx_JASAEL_pdf_archiveJASMANvol_145iss_3EL222_1.pdf)）
- Gardner (1997, MIT 学位論文)：非個人化したヘッドホン再生では、特に前方ターゲットで頭内定位や前後反転が起きやすい — [Gardner thesis](https://sound.media.mit.edu/Papers/gardner_thesis.pdf)

### Inferences
- いまの「仰角オフセット（別の仰角の HRIR を使う）」は N1 の周波数もまとめて動かすので、理にかなっている（N1 は仰角とともに上昇する）。ただし、それに加えて前方 HRIR に **7 kHz 付近のノッチ（Q≈4–6, −6〜−10 dB）** を足すか、**8 kHz 付近のエネルギーを下げる**ことが、浮き上がりに対する直接の手段になる。biquad 1段で済むので実装は非常に簡単。
- 「2–10 kHz の合計エネルギーが多いほど上に聞こえる」ことから、前方方向に限って 2–10 kHz を緩くシェルフ／チルトで下げる手もある。ただし So et al. では 2.4–6.3 kHz の「増幅」が前方化に有効だった。前方化（3–6 kHz を上げる）と仰角を下げる（7–10 kHz を下げる）を両立させるには、**4 kHz 付近は上げ、7–9 kHz は下げる**という帯域の切り分けが妥当（推測。組み合わせの実験データはない）。
- 垂直ブラー（±8° polar の HRIR 平均）は精度を上げた唯一の操作。KU100 特有の鋭いノッチ構造を「汎化」する前処理としてロード時に適用できる（推測）。

### Gaps
- Acta Acustica 2025 論文の上方バイアスの角度（何度上に聞こえたか）は本文が取れず未確認。
- 「7–8 kHz ピークの除去」を前方HRTFに適用して、仰角バイアスが何度減ったかを直接測った研究は見つからなかった。
- 前方仰角バイアスを一定の仰角オフセットで補正した研究の効果量も見つからなかった。

---

## Q5. 胴体・肩反射（snowman モデル）の寄与と KU100

### Takeaway
snowman モデル（頭部球＋胴体球、Algazi/Duda）は、肩反射と胴体の影による仰角手がかりを与える。ただし Duda は、肩反射は「最も弱い仰角手がかり」だとしている。Fraunhofer（Dick & Herre, AES 2023）は、耳の高さより下では胴体の影による手がかりが強く、前後誤判定が減り、低仰角の精度が上がると報告している。KU100 は頭部のみのダミーヘッドなので胴体の手がかりがない。正面水平方向に対しては補助的な効果にとどまると推定する。

### Cited Findings
- snowman モデルのパラメータは頭部半径・胴体半径・首の高さ。肩反射（shoulder bounce）は頭上の音源で目立つ。胴体の影で「1 kHz 以上の大きな減衰」が一定範囲の仰角で生じる。胴体反射と胴体の影は、どちらも潜在的に重要な仰角手がかりになる — [UC Davis IDAV / eScholarship](https://escholarship.org/content/qt2xq8r3mj/qt2xq8r3mj.pdf?t=ptt2w7); [eScholarship](https://escholarship.org/content/qt7rf421w9/qt7rf421w9.pdf?t=ptt2wp)
- 先行する統計モデルでは、肩反射が最も弱い仰角手がかりだった。主要な単耳の仰角手がかりは耳介回折 — [eScholarship (Duda)](https://escholarship.org/content/qt7rf421w9/qt7rf421w9.pdf?t=ptt2wp)
- Algazi et al. (2001)：胴体の効果は比較的弱く、低周波の前後手がかりについての知見は割れている。胴体は有意な前後手がかりを与えないとする研究がある一方、正しい低周波スペクトルを与えると前後識別が改善したとする研究もある **[検索要約経由]** — [MSU VRX paper](https://web.pa.msu.edu/acoustics/vrx.pdf) / [PMC2814998](https://pmc.ncbi.nlm.nih.gov/articles/PMC2814998/)
- Dick & Herre (Fraunhofer, AES 2023)、"Investigation of the Impact of Spectral Cues from Torso Shadowing on Front-Back-Confusion and Perceived Differences along Cones of Confusion"：HRTF の手がかり差は耳の高さより下で明らかに大きい。ヘッドホン試験で音源位置の違いの知覚可能性が有意に上がり、低仰角で前後誤判定が減り垂直定位精度が上がった **[アブストラクトのみ、数値は未取得]** — [Fraunhofer publica](https://publica.fraunhofer.de/entities/publication/4dc2b2f6-1e93-42a9-a7bf-e76399748a7b); [AES e-lib 22254](https://aes.org/e-lib/browse.cfm?elib=22254)
- 楕円体の胴体と解析的な胴体遅延でリアルタイム化した snowman 拡張モデルがある（Reijniers ら, Forum Acusticum 2023）— [euracoustics FA2023 000226](https://dael.euracoustics.org/confs/fa2023/data/articles/000226.pdf)
- KEMAR は頭部と胴体を持つ。Neumann の KU80i/KU81i は胴体を持たない（KU100 はその比較に含まれていない）— [Toledo & Møller AES 2009](https://vbn.aau.dk/ws/files/227876843/2009_Toledo_and_M_ller_AES_Convention.pdf)
- KU100 の球面 HRIR 集（Bernschütz / TH Köln）は「KU100 ダミーヘッド」として測定されている — [Zenodo 3928297](https://zenodo.org/records/3928297); [Arend et al. TMT2016](https://zenodo.org/records/4297951/files/Arend_TMT2016.pdf)

### Inferences
- KU100 は頭部（耳介つき）だけで胴体・肩がないので、SADIE II の KU100 HRIR には胴体由来の肩反射（頭上方向で約1 ms 前後の遅延の櫛形フィルタ）と、低仰角の胴体影がない。この点は一般的な製品知識による推測で、一次資料での明示的確認は今回できていない。
- 実装案：肩反射を1タップ（遅延 τ(el) ≈ 0.3〜1.2 ms、ゲイン −6〜−10 dB、1–2 kHz 以下を通すローパス付き）として HRIR に加算する。胴体の影は、下方方向で 1 kHz 以上を緩く減衰させるシェルフで近似できる。実装はやさしい。
- ただし前方の水平方向に対する効果は、文献上は弱いか不明。優先度は低い。前方の「浮き上がり」対策としては、肩反射がないことで下方の手がかりが欠けている可能性はある（推測）。

### Gaps
- KU100 に肩反射を付加したときの前後誤判定・仰角の効果量は見つからなかった。
- Dick & Herre 2023 の具体的な誤判定率は未取得。

---

## Q6. ITD・頭部サイズの個人化

### Takeaway
ITD は主に左右（側方）方向の手がかりで、個人化すれば側方精度は上がるが、前後や正面の外在化への寄与は小さい。Romigh & Simpson では、ITD を含む intraconic 以外の成分を入れ替えても側方誤差の変化は1–2°以下だった。Zhang & Hartmann では、ITD が200 µs を超えると前後識別が低下する傾向があった。頭幅から ITD をスケールするのは実装が非常に簡単だが、前方強化の主手段ではない。

### Cited Findings
- 側方定位は非個人HRTFでもほとんど劣化しない。成分を入れ替えても側方誤差の変化は1–2°以下（10 s 刺激では1°以内）— [Romigh & Simpson 2014, PMC4249451](https://pmc.ncbi.nlm.nih.gov/articles/PMC4249451/)
- ITD が200 µs 未満なら前後識別は保たれるが、それより大きいと概して成績が下がる（個人差あり）— [Zhang & Hartmann 2010, PMC2814998](https://pmc.ncbi.nlm.nih.gov/articles/PMC2814998/)
- 人体寸法による HRTF スケーリングで ITD を個人化する研究（Gutiérrez-Parera ら）は、ITD は特に方位角の定位で重要な手がかりで、個人化で空間定位の改善が見込めるとしている **[snippet]** — [Springer chapter](https://link.springer.com/chapter/10.1007/978-3-031-04021-4_4) / [riunet UPV](https://riunet.upv.es/handle/10251/199845?show=full)
- KEMAR の ITD を参加者の頭サイズに合わせて変更し、50%/150% のスケーリングも試した学習研究がある（Forum Acusticum 2023）**[snippet]** — [euracoustics FA2023 000412](https://dael.euracoustics.org/confs/fa2023/data/articles/000412.pdf)

### Inferences
- いまのパイプラインは ITD を分数遅延で独立に扱っているので、ITD スケール係数 s（頭幅 / KU100 の頭幅）を掛けるだけで実装できる。MediaPipe の顔ランドマークから頭幅の比を推定することも可能（推測）。
- 正面付近では ITD が0に近いので、ITD スケーリングが正面の手がかりに与える影響は理論的に小さい。ただし頭部追従中に ITD が変化する率（dITD/dθ）が自分の頭と合うと、動的な前後判別の整合性は上がる可能性がある（推測、データなし）。

### Gaps
- ITD 個人化が外在化や前方定位に与える効果量を直接示す研究は見つからなかった（Lindau / Brinkmann の該当論文は今回見つからず）。

---

## Q7. 自由音場等化と拡散音場等化、前方の音色

### Takeaway
SADIE II は拡散音場補償版（DFC）を配布している（設定ファイルのデフォルトは DFC 版）。拡散音場等化では、全方向平均（前方の外耳道共鳴を含む約2–5 kHz のピークの平均）が除かれる。そのため、ヘッドホン側の補正が一致していないと、前方方向の音色が「前らしくない」方向に変わる可能性がある。Møller (1992) は、正面音源が後ろや近くに聞こえる・頭内定位になるのは典型的な問題で、主因は耳介の個人差だとしている。前方強調の重みを付けた拡散音場等化が前方再現を改善するという AES 論文があるが、未検証。

### Cited Findings
- SADIE II：KU100 と KEMAR を含む20名分を、Genelec 8010 で半径1.2 m で測定した。後処理として低周波補償と拡散音場等化を行っている。旧版の設定ファイルはデフォルトで拡散音場補償版（44.1 kHz）を読み込む — [Armstrong et al. 2018, Applied Sciences 8(11):2029](https://www.mdpi.com/2076-3417/8/11/2029); [York SADIE II](https://www.york.ac.uk/sadie-project/database.html); [Zenodo](https://zenodo.org/records/12092466)
- 自由音場等化は正面入射に対してダミーヘッドを平坦化し、拡散音場等化は全方向平均の方向非依存成分を除く。ヘッドホンとダミーヘッドの両方を拡散音場等化すると、聴取者間の一貫性が保たれる（Larcher et al., AES 1998）**[snippet]** — [AES e-lib 8322](https://www.aes.org/e-lib/browse.cfm?elib=8322); [Schärer & Lindau 2009](https://www2.ak.tu-berlin.de/~akgroup/ak_pub/2009/Schaerer_2009_Evaluation_of_Equalization_Methods_for_Binaural_Signals.pdf)
- 正面音源が後方や至近に聞こえることや頭内定位は、バイノーラル再生の典型的な問題。原因の一つは耳介の個人差で、正しい前方定位を保証できるのは本人の耳での収録だけだという。静止頭でも広帯域音なら前後を区別できるので、頭部運動の欠如だけでは説明できない — [Møller 1992](https://vbn.aau.dk/ws/files/54564101/Moller_1992.pdf)
- 拡散音場等化を前方強調に適合させると前方の再現が改善し、その代わり側方の忠実度が下がる **[未検証: 検索要約のみ。原文は403]** — [AES e-lib 19689](https://www.aes.org/e-lib/browse.cfm?elib=19689)
- Kulkarni & Colburn (2000)：ヘッドホンの装着ごとに鼓膜位置の信号が変わり、8 kHz 以上の差異が大きく、HRTF シミュレーションには不十分になる — [Zhang & Hartmann 2010 による引用, PMC2814998](https://pmc.ncbi.nlm.nih.gov/articles/PMC2814998/)

### Inferences
- 実装案：DFC 版 HRIR を使っている場合、最終段に「前方方向の HRTF と拡散音場平均の比」の一部（例：50%）を戻すグローバル EQ をかける。これは自由音場寄りの等化にすることで、前方の外耳道共鳴ピーク約2.5–4 kHz が戻る。So et al. の前方帯域 2.4–6.3 kHz の増幅とも方向が一致する（推測）。
- 逆に、前方 HRTF 自体が拡散音場平均に近い形になっていると、前方方向に特徴的なスペクトルが「平坦すぎ」て、頭内定位や後方定位を招く可能性がある（推測）。
- 8 kHz 以上のヘッドホン個体差が大きいので、10–15 kHz の後方帯域（Blauert）を使う補正は、ヘッドホンによって結果が変わるリスクが高い。

### Gaps
- DFC 版と自由音場等化版で、前後誤判定率や前方定位を直接比較した定量研究は見つからなかった。
- AES 19689 の書誌と数値は未確認。

---

## Q8. 各手法の実装難易度（自前 HRIR パイプライン／AudioWorklet 前提）

### Takeaway
ロード時（HRIR 前処理）で済むものが多く、実行時コストはほぼゼロ。効果の根拠が強い順に、(1) 前方方向の 7–8 kHz ノッチ／減衰（仰角バイアス対策）、(2) So et al. 型の前方帯域 EQ（約400 Hz と約4 kHz を上げ、約12 kHz を下げる）、(3) 混同円錐内スペクトル強調（α>1）、(4) 周波数スケーリングや N1 シフトによる簡易パーソナライズ UI。

### Cited Findings
- 7 kHz ノッチ（Q6, −10 dB）は全被験者で下方バイアスを生じ、水平（0°）条件で最良の操作だった — [Rajendran & Gamper 2019](https://microsoft.com/en-us/research/uploads/prod/2019/03/DAFx_JASAEL_pdf_archiveJASMANvol_145iss_3EL222_1.pdf)
- 正面 0° では band1/3/6 の +12 dB、band5 の −12 dB で誤差が71%減 — [So et al. 2011](https://www.ieda.ust.hk/dfaculty/so/pdf/So-et-al-2011-HumanFactors.pdf)
- 混同円錐内強調で垂直誤差が最大33%減 [snippet] — [US8428269](https://patents.google.com/patent/US8428269)
- 前後判断には P1 と N1 の精度が重要で、N2 は粗くてよい — [Hisatsune & Akagi 2013](https://dspace.jaist.ac.jp/dspace/bitstream/10119/11511/1/NCSP2013_Hisatsune.pdf)
- 周波数スケーリングで個人間のスペクトル差が中央値15.5%減、最適係数の中央値1.061 — [Middlebrooks 1999 要約](https://www.bohrium.com/paper-details/individual-differences-in-external-ear-transfer-functions-reduced-by-scaling-in-frequency/812782955607883776-582)

### Inferences
| 手法 | 処理の場所 | 難易度 | 根拠の強さ（前方・前後） |
|---|---|---|---|
| 前方 HRIR に 7 kHz ノッチ／8 kHz 減衰（仰角が下がる） | ロード時に biquad を畳み込み、方向重み付き | 低 | 中〜強（JASA-EL、N=15、向きは全員一致） |
| Blauert／So 型の前方帯域 EQ（+400 Hz, +4 kHz, −12 kHz） | ロード時、方向重み付き | 低 | 中（Human Factors、N=32、KEMAR） |
| 垂直ブラー（±8° polar の HRIR 平均） | ロード時 | 低 | 中（精度が上がった唯一の操作） |
| 混同円錐内スペクトル強調 H'=M+α(H−M) | ロード時（全方向の dB スペクトル→円錐平均→最小位相化→ITD 再付与） | 中 | 中（WASPAA＋特許、数値は特許要約経由） |
| 周波数スケーリング k（Middlebrooks） | ロード時（スペクトル再サンプル→最小位相化）、スライダーで再計算 | 低〜中 | 中（acoustic な根拠は強く、定位の数値は未取得） |
| N1 シフト（飯田型）・聴取チューニング | ロード時（N1 検出→逆ピーク＋新ノッチの biquad） | 中〜高（ノッチ自動検出が難所） | 中（前後は本人HRTFと同等の報告） |
| 肩反射・胴体影の付加 | ロード時（遅延タップ＋LPF） | 低 | 弱（前方水平には効果が不明） |
| ITD の頭幅スケール | 実行時の係数1つ | 非常に低 | 弱（側方用、前方には寄与が小さい） |
| 自由音場寄りの再等化（DFC 版の前方共鳴を一部戻す） | 最終段のグローバル EQ | 低 | 弱〜中（定量データなし） |

- AudioWorklet 側の追加は不要。すべて「HRIR を作り直して既存の畳み込みに渡す」形にでき、スライダーを動かしたら HRIR セットを再生成する（数十 ms〜数百 ms 程度と推定）。
- 前方強調 EQ は前後の差を作ること自体が目的なので、頭部追従で音源が前から横・後ろへ移ると EQ の重みも滑らかに変わる必要がある。方向ごとの HRIR に焼き込む方式なら自動的にそうなる。

### Gaps
- これらを組み合わせたときの相互作用（例：4 kHz を上げつつ 7 kHz にノッチを入れる）を評価した研究は見つからなかった。A/B 聴取で自前検証するのが現実的。
