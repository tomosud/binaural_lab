# Frontal externalization and front-back disambiguation on headphones: non-spectral techniques (room/BRIR, virtual loudspeakers, crossfeed, dynamic cues, multisensory cues)

Scope note: covers fixes other than editing the HRTF spectrum. Several key papers (Best et al. 2020 review, Catic 2015, Hassager 2016, McAnally & Martin 2014) could not be fetched in full (403 or CAPTCHA on PMC/SAGE/PubMed). Claims taken from abstracts, search-engine snippets or secondary citations are marked **[secondary]**. Hendrickx et al. 2017 (JASA), Hoppe et al. 2024 (arXiv) and Engel et al. 2019 (AES) were read in full.

## Q1. Why is the frontal (median-plane, 0°) direction the hardest to externalize on headphones?

### Takeaway
Frontal and rear sources have nearly zero interaural differences in the direct sound, and those differences are the strongest static externalization cues. A frontal source on headphones is therefore close to a diotic signal, which is the classic in-head condition. A symmetric room adds little, because its early reflections are also nearly identical at both ears. Lateral sources are externalized almost always even with non-individual HRTFs. Frontal and rear sources collapse, and they benefit most from dynamic (head-tracked) cues.

### Cited Findings
- Hendrickx et al. (2017) open by noting that "several studies report a collapse of externalization, especially with frontal and rear virtual sources" with non-individualized HRTFs. — [Hendrickx et al. 2017, JASA 141(3):2011–2023 (full text)](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- In the same study, lateral azimuths were already "reasonably high" without head tracking, so tracking added nothing significant there. Frontal and rear azimuths improved significantly with tracking. Even with tracking, "scores were not always high, especially for frontal sources." — [Hendrickx et al. 2017](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Lateral stimuli were "almost always judged to be external", while frontal or rear stimuli were "much more likely to be perceived inside the head". **[secondary: search snippet of the HAL copy]** — [Hendrickx et al. 2017 HAL](https://hal.sorbonne-universite.fr/hal-01525838)
- Hoppe et al. state that externalization is most robust with larger interaural differences, so sources "on or close to the median plane are perceived more internalized compared to lateral sources" (citing Brimijoin et al. 2013 and Leclère et al. 2019). — [Hoppe, van de Par, Flanagin, Ewert 2024, arXiv:2408.14198](https://arxiv.org/pdf/2408.14198)
- Hoppe et al. also write that "a frontal sound source … does not cause binaural cues in the direct sound", and that a symmetric listener and source placement gives "nearly identical early reflections at both ears". A diotic, static frontal rendering still got about 67% externalization ratings, which they attribute to the frontal direction giving limited binaural cues anyway. — [Hoppe et al. 2024](https://arxiv.org/pdf/2408.14198)
- A DAGA 2019 paper reports that frontal sources are especially hard to reproduce binaurally: "vertical mislocalization, in-head localization, an unnatural source widening". **[secondary: search snippet, PDF not parseable]** — [DAGA 2019 paper 000309](https://pub.dega-akustik.de/DAGA_2019/data/articles/000309.pdf)
- The Best et al. 2020 review notes that distance studies were often run "under conditions in which externalization is known to be weak (e.g., a frontal source or diotic listening)". **[secondary: snippet]** — [Best, Baumgartner, Lavandier, Majdak, Kopčo 2020, Trends in Hearing 24](https://doi.org/10.1177/2331216520948390)
- In the Baumgartner/Majdak model meta-analysis, static externalization was best predicted by a fixed weighted sum of monaural spectral shape (about 60%) and interaural spectral shape (about 40%) cues. The final model error was about 12% of full scale. Spectral smoothing degraded ratings "more gradually for the lateral as compared to the frontal direction", so frontal externalization is more fragile to spectral errors. — [Baumgartner & Majdak, bioRxiv 2020.04.30.068817 v6](https://www.biorxiv.org/content/10.1101/2020.04.30.068817v6.full)
- In the same model, ipsilateral weighting of monaural cues grows with lateral angle (Φ = 13°). At 0° both ears count equally, and interaural spectral cues are near zero. — [Baumgartner & Majdak bioRxiv](https://www.biorxiv.org/content/10.1101/2020.04.30.068817v6.full)

### Inferences
- At 0° the system relies on monaural spectral cues alone, which are the cues a generic KU100 HRIR gets most wrong for a given listener. It also relies on room cues, and those carry little binaural information for a symmetric source. That combination explains the users' report that the front is weak while the sides are fine.
- The front-elevation correction slider changes the spectrum. It cannot add the missing interaural information. Fixes that add interaural information at 0° are more direct: asymmetric or decorrelated reflections, a binaural (not diotic) reverb tail, and head-tracked dynamic ITD/ILD.

### Gaps
- I found no study that gives frontal-versus-lateral externalization percentages for static, non-individual HRTFs in one table. Hendrickx 2017 Fig. 3 has per-subject scores but no extractable table numbers.
- Leclère, Lavandier & Perrin 2019 (JASA 146(4):2309) is said to show lower externalization near the median plane, but I could not get its numbers. — [HAL record](https://hal.umontpellier.fr/CAP_CRNL/hal-02378195v1)

## Q2. Room/BRIR: which reflection components matter for frontal externalization?

### Takeaway
Reverberation helps only to the extent that it produces interaural differences. Diotic reverb barely helps, and Catic et al. found binaural reverberation matters most for frontal sources. The early part, about 20–80 ms, does most of the work; tails beyond about 80–100 ms add little externalization. Spectral detail matters much more in the direct sound than in the reverb. A mismatch between the simulated room and the listener's real room (room divergence) lowers externalization, and adjusting DRR only partly offsets that.

### Cited Findings
- Catic, Santurette & Dau 2015: presenting the reverberant part diotically "caused a clear reduction in externalization ratings". The amount of short-term binaural cue fluctuation (ILD fluctuations) matched externalization ratings. Compressing ILD fluctuations reduced externalization for speech with energy above about 1 kHz but not for low-pass speech. **[secondary: abstract/snippet]** — [Catic et al. 2015, JASA 138(2):1154 – PubMed](https://pubmed.ncbi.nlm.nih.gov/26328729/); [DTU Orbit](https://orbit.dtu.dk/en/publications/the-role-of-reverberation-related-binaural-cues-in-the-externaliz/)
- Front-specific point, as summarized in a review: binaural cues from reflections matter more "when the direct sound itself contains only weak binaural cues (e.g., frontal sources)" and less for lateral sources. **[secondary]** — [search summary of Best et al. 2020 / Catic](https://doi.org/10.1177/2331216520948390)
- Li et al. (Appl. Sci. 2019) cite Catic: monaural (identical in both ears) reverberation "was not sufficient to externalize a virtual sound image well, especially for frontal sound sources". **[secondary: snippet]** — [Li, Schlieper, Peissig 2019, Appl. Sci. 9(3):460](https://doi.org/10.3390/app9030460)
- Li et al. 2019: reverberation between 20 and 80 ms (early reflections) changed the degree of externalization. Extending it beyond about 80–100 ms "did not increase externalization further". They also say it is unclear how this changes from lateral to frontal incidence; their tests used a lateral source. **[secondary: snippet]** — [Li et al. 2019 Appl. Sci.](https://www.mdpi.com/2076-3417/9/3/460); related [DAGA 2019 (45° source, BRIRs truncated to 260 ms)](https://pub.dega-akustik.de/DAGA_2019/data/articles/000396.pdf)
- A 2019 Trends in Hearing paper (Courtois et al.) reports "early reflections up to 80 ms were sufficient" in prior work, and that BRIRs contribute substantially to externalization. **[secondary]** — [Courtois et al. 2019 TiH](https://infoscience.epfl.ch/record/272775/files/2019_TiH_Courtois_Perception%20of%20auditory%20distance.pdf?version=1)
- Hassager, Gran & Dau 2016 (JASA 139(5):2992): smoothing the direct part of the BRIR reduced externalization. Smoothing the reverberant part "affected the listeners' externalization ratings only very little". — [Baumgartner & Majdak bioRxiv, summarizing Exp. III](https://www.biorxiv.org/content/10.1101/2020.04.30.068817v6.full); [DTU Orbit](https://orbit.dtu.dk/en/publications/the-role-of-spectral-detail-in-the-binaural-transfer-function-on-/); smoothing algorithm in [AMT sig_hassager2016](https://www.amtoolbox.org/amt-1.1.0/doc/signals/sig_hassager2016.php)
- Begault, Wenzel & Anderson 2001 (JAES 49(10):904; 9 subjects; 0°, ±45°, ±135°, 180°; anechoic vs early reflections vs full reverb with RT 1.5 s): reverberation had a "positive and significant" effect on speech externalization. Individualized HRTFs did not. — [Semantic Scholar](https://www.semanticscholar.org/paper/Direct-comparison-of-the-impact-of-head-tracking,-a-Begault-Wenzel/2e0c56791cbc938ae60c60ece5f06f8c2b089421); design details from [Hendrickx 2017 review section](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Hoppe et al. 2024 (frontal virtual source, 1–6 m, HMD visuals): reverberation and larger room size were the only factors that significantly raised externalization. Externalization rose with source distance and flattened around 3 m. — [Hoppe et al. 2024](https://arxiv.org/pdf/2408.14198)
- Room divergence effect (Werner, Klein et al., TU Ilmenau): a mismatch between the listening room and the synthesized room lowers externalization, and congruence raises it. Adapting a BRIR's DRR to the actual room improves externalization "slightly" but does not remove the effect. Training on room combinations can shrink or enlarge it, which points to an expectation-based "auditory room model". **[secondary: abstracts]** — [Werner et al. 2016 QoMEX summary](https://www.semanticscholar.org/paper/A-summary-on-acoustic-room-divergence-and-its-on-of-Werner-Klein/4b4b573720b00f295aca6e6a46092aca8e7e1701); [DRR adjustment paper](https://www.researchgate.net/publication/308803446_Adjustment_of_the_Direct-to-Reverberant-Energy-Ratio_to_Reach_Externalization_within_a_Binaural_Synthesis_System); [Klein, Werner, Mayenfels 2017 JAES (training)](https://aes.org/publications/elibrary/elibrary-page/?id=18553)
- Gil-Carvajal et al. 2016 (Sci. Rep. 6:37342): externalization dropped when the sounds were played back in a room different from the recording room. The drop came from incongruent auditory room cues, not from the visual impression of the room. Distance was the most sensitive attribute; direction and compactness were room-independent. — [Gil-Carvajal et al. 2016](https://www.nature.com/articles/srep37342)
- Room-divergence thresholds have also been studied by Meta/Facebook Reality Labs (pilot study). **[not read]** — [Towards determining thresholds for room divergence](https://research.facebook.com/file/1268695427274070/Towards-determining-thresholds-for-room-divergence--A-pilot-study-on-perceived-externalization.pdf)

### Inferences
- For our system, the most important check is whether the 8-line FDN gives decorrelated left and right outputs (low interaural coherence), rather than a near-mono tail. A diotic or highly coherent tail is the condition Catic found to hurt, most of all for frontal sources. Cost: near zero (different output tap matrices or all-pass decorrelators per ear).
- First-order image sources from a symmetric room give almost identical reflections at both ears for a 0° source. Making the frontal source's reflection pattern interaurally different should add cue fluctuations: an asymmetric listener position, unequal side-wall distances, or per-ear randomized delays and gains for later reflections. A dense, interaurally decorrelated early cluster in the 20–80 ms window appears more useful than lengthening RT60 beyond 0.5 s. Higher-order image sources or a "diffuse early" stage (e.g., velvet-noise or decorrelated taps into the FDN at about 10–80 ms) are cheap in an AudioWorklet (sparse FIR).
- The direct path should keep its full HRTF detail. Smoothing or simplifying the reflections' HRTFs (e.g., panning to 6 virtual speakers) is supported by Hassager 2016, so the current architecture is consistent with that finding.
- Room divergence argues for a modest, "plausible small-room" RT (about 0.3–0.6 s) and a DRR consistent with the user's likely real room. Large concert-hall tails may hurt plausibility for desk listeners. A user-selectable "match my room" preset is a cheap mitigation.

### Gaps
- I found no peer-reviewed study that isolates the floor reflection's role for frontal externalization.
- I found no direct comparison of first-order versus higher-order image-source models for frontal externalization. The 20–80 ms window comes from lateral-source studies.
- The Best 2020 review full text (numbers on IACC thresholds) could not be retrieved.

## Q3. Virtual loudspeaker products (Smyth Realiser, Waves Nx, Dolby Headphone): what makes front speakers feel in front?

### Takeaway
The best evidence points to three ingredients together: personalized BRIRs measured in the listener's own room (which also avoids room divergence), headphone-specific equalization, and head tracking. No independent blind test of the Realiser against real loudspeakers was found.

### Cited Findings
- A patent describes the Smyth Realiser's distinguishing features as personalization (in-ear microphone measurement taking under 5 minutes), head tracking, and measurement of the actual listening space and playback chain. — [US10805754 patent text](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10805754)
- Smyth's own patent argues that when real and virtual loudspeakers coincide from the listener's viewpoint, the virtual sound appears to come from the real loudspeaker. This is a design claim. — [US7936887B2](https://patents.google.com/patent/US7936887)
- Sound On Sound's Realiser A8 review: convincing for listening, though not quite enough for heavy-duty mixing. It notes that most other products do not keep the virtual room stationary when the head moves. — [Sound On Sound review](https://www.soundonsound.com/reviews/smyth-research-realiser-a8)
- Brimijoin et al. 2013 (individual BRIRs, room RT30 = 0.35 s, ±25° frontal azimuths): externalization was high for static heads, and it collapsed when the head moved without tracking. — [Brimijoin, Boyd, Akeroyd 2013, PLoS ONE 8:e83068](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC3846779/); details in [Hendrickx 2017](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)

### Inferences
- For a browser app without individual BRIRs, the practical analogue is a "virtual stereo pair at ±30° in a small room plus head tracking". A frontal phantom image from a ±30° pair gets real interaural cues from each speaker. This is speculative for our use and should be tested as an A/B against a direct 0° HRIR.

### Gaps
- No independent quantitative evaluation of Waves Nx or Dolby Headphone frontal externalization was found.

## Q4. Crossfeed (Bauer, Linkwitz, Meier) and the frontal image

### Takeaway
Crossfeed is a low-order approximation of loudspeaker crosstalk (frequency-dependent ITD/ILD). It makes stereo material less "super-wide" and somewhat more centred. I found no peer-reviewed evidence that it externalizes frontal sources. In a full HRTF renderer it is redundant.

### Cited Findings
- A vendor description (Beyerdynamic) says headphones' isolated per-ear signals give an unnaturally wide image, and crossfeed models frequency-dependent time and level differences to restore a more centred image. Vendor claim, not a test. — [Beyerdynamic support](https://support.beyerdynamic.com/hc/en-us/articles/24721890938908-How-does-the-crossfeed-model-work)
- Evidence on the Linkwitz-style circuit found only in anecdotal forum reports. — [diyAudio thread](https://www.diyaudio.com/community/posts/7162419/)

### Inferences
- Our HRIR path already contains the interaural cross-paths. Adding crossfeed would double-count them and mainly shrink the image. It is not a front-externalization tool for this architecture.

### Gaps
- Bauer 1961 (JAES) and controlled listening tests of crossfeed on externalization were not retrieved.

## Q5. Dynamic cues: head tracking, latency, movement size, source motion, simulated movement

### Takeaway
Head-tracked self-motion is the single strongest non-spectral fix for frontal and rear sources. Hendrickx 2017 measured about +31 to +38 percentage points in externalization rate at 0° and 180°, and nothing for lateral sources. Movements must be large enough; involuntary micro-movements of about 3° did nothing. Externalization persisted after the head stopped moving, and a single ±90° rotation produced lasting gains in naive listeners. Moving the head without tracking, so the scene is head-locked, actively hurts externalization. Source movement without tracking helps less than tracked head movement. Latency around 50–70 ms is generally acceptable. Above about 73 ms, front-back errors rise only when responses are time-limited.

### Cited Findings
- Hendrickx et al. 2017 (10 experienced subjects; 8 s speech; 3 interleaved non-individual HRTF sets; 12 azimuths; tracker latency 48.1 ms ± 5.3 ms, updated at 300 Hz): with head movement plus tracking, the externalization rate at 0° and 180° rose by about +38% versus a static head without tracking, and about +31% versus a static head with tracking. Averaged over all azimuths the gain was only about +12% and +11%, because lateral sources showed no improvement. — [Hendrickx et al. 2017](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Same study: ratings were taken in the last 2.5 s after subjects had returned to facing forward and stopped moving, and externalization persisted. Informally it persisted "as long as the stimulus remains the same" (same voice, azimuth and HRTF). — [Hendrickx 2017](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Same study: head tracking with a "still" head gave no improvement. Involuntary movements were often below minimum audible movement angles, and even the largest (≥3° in 30% of trials) did not raise externalization. The authors conclude that head movements "need to be sufficiently large". — [Hendrickx 2017](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Same study: moving the head without tracking "considerably affected externalization in a negative way, at all azimuths". — [Hendrickx 2017](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Brimijoin et al. 2013: on headphones, world-fixed virtual signals were externalized 65% of the time versus 20% for head-fixed signals, regardless of impulse-response fidelity. For real free-field frontal sources, head-locked motion dropped externalization to 23% from 63% for fixed sources. Subjects rotated their heads gently by ±15°. — [Brimijoin et al. 2013](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC3846779/); [Hendrickx 2017 summary](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Hendrickx et al. 2017b (JAES 65(7/8):589–599): "a single ±90° head rotation is sufficient to cause persistent and substantial improvements of perceived externalization in naive listeners". Source movements without tracking also helped, but less than tracked head movements. — [Hoppe et al. 2024 citing Hendrickx 2017b](https://arxiv.org/pdf/2408.14198); [AES e-lib 19174](https://aes2.org/publications/elibrary-page/?id=19174)
- Wenzel 1995 (6 subjects; 3 s noise; non-individual HRTFs): tracking plus movement raised the externalization rate from 74.5% to 83.5%, averaged over 40 positions. — [Hendrickx 2017 review section](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Begault et al. 2001: tracking did not significantly raise externalization when averaged over azimuths with 3 s stimuli. Hendrickx argues that short stimuli and averaging across azimuths masked frontal and rear gains. — [Hendrickx 2017](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Simulated or emulated movement without a tracker: Wersényi (2009) found that emulating small head movements of 2° raised externalization rates for about 20% of subjects. Weak evidence; original not retrieved. — [Hendrickx 2017 citing Wersényi 2009](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Unsupported heads drift by up to about 5° in azimuth even when "still" (König & Sussmann 1955). — [Hendrickx 2017](https://www.conservatoiredeparis.fr/sites/default/files/Recherche-Editions/CNSMDP_JASMAN_vol_141_iss_3_2011.pdf)
- Wightman & Kistler 1999 (JASA): front-back confusions nearly disappeared when head movements were encouraged. With the head fixed, confusions disappeared only when the listener (not the experimenter) moved the source. — [Semantic Scholar](https://www.semanticscholar.org/paper/Resolution-of-front-back-ambiguity-in-spatial-by-Wightman-Kistler/92d5c76079540a608c6492b8db2fdc3504a0fad5); [Hoppe 2024 (only listener-induced movement helps)](https://arxiv.org/pdf/2408.14198)
- Movement size for front-back: rotation through an azimuth window as narrow as 4° significantly reduced front-back confusions, and a 32° window almost eliminated them. Yaw helps; pitch does not. **[secondary: snippet attributed to a study reviewed in McAnally & Martin 2014]** — [McAnally & Martin 2014 (PMC4130110)](https://pmc.ncbi.nlm.nih.gov/articles/PMC4130110/)
- Latency: Brungart et al. 2004 (latencies 12–243 ms) found no impact on accuracy with open-ended responses even at 243 ms. With time-limited responses, latency above 73 ms raised angular error and front-back confusions; under about 70 ms was judged adequate. — [Brungart et al. 2004 ICAD (core.ac.uk)](https://core.ac.uk/download/19315119.pdf); [summary page](https://scholar.usuhs.edu/en/publications/effects-of-headtracker-latency-in-virtual-audio-displays/)
- Detection thresholds: Brungart et al. 2006 (JAES) found the best listeners detected 60–70 ms for isolated sounds (about 25 ms lower with a low-latency reference tone) and concluded under 60 ms is adequate. Lindau 2009 found individual thresholds from 52 ms to 187 ms; only 3.4% were at or below 64 ms, and no relation to head velocity was found. A 2023 Forum Acusticum study reported median thresholds of about 195–207 ms across rotation-speed conditions. — [Brungart, Simpson 2005 ICAD](http://www.icad.org/Proceedings/2005/BrungartSimpson2005.pdf); [Lindau 2009](https://www2.users.ak.tu-berlin.de/akgroup/ak_pub/2009/Lindau_2009_The_Perception_of_System_Latency_in_Dynamic_Binaural_Synthesis.pdf); [FA2023 paper](https://dael.euracoustics.org/confs/fa2023/data/articles/000605.pdf)
- Wenzel 1999 (NASA): a latency of 250.4 ms was noticeable in mean ratings, but localization accuracy was comparable for the shortest and longest latencies tested. — [NASA Wenzel 1999](https://hsi.arc.nasa.gov/publications/Wenzel_1999_system_lantency_virtual_sounds.pdf)

### Inferences
- MediaPipe webcam tracking at 50–100 ms sits at or slightly above the 60–73 ms comfort zone. It should still resolve front-back for continuous sources (Brungart: open-ended accuracy intact up to 243 ms) and give the externalization benefit, since Hendrickx used 48 ms. Reducing latency matters less than tracking robustness.
- Tracking dropouts are dangerous. When MediaPipe loses the face, the scene becomes head-locked while the user moves, which is the MØ condition that strongly reduces externalization. Hold the last pose, decay slowly toward 0° rather than snapping, and smooth with prediction.
- Onboarding gesture: ask the user to make one slow ±30–90° yaw sweep at the start, or when a frontal source appears. Hendrickx 2017b shows a single ±90° rotation gives persistent gains, and 32° is near-saturating for front-back. Cost: UI only.
- Without a tracker, a slow source orbit or "wobble" (a few degrees, user-triggered) may help a little. Evidence: source movement helps less than tracked head movement; 2° emulated movement helped about 20% of subjects; Wightman & Kistler found only listener-controlled source motion resolves front-back. An XY-pad or mouse-controlled "virtual head yaw" is therefore preferable to automatic jitter. Cost: trivial (modulate the azimuth fed to the HRIR interpolator).

### Gaps
- I found no study on automatic, non-listener-controlled "virtual head rotation" specifically for frontal externalization beyond Wersényi 2009 (original not retrieved).
- Translational (parallax) cues from webcam x/y tracking have no frontal-specific data. Hoppe 2024 found parallax played no significant role for distance.

## Q6. Visual and contextual cues; training and learning

### Takeaway
Vision mainly calibrates distance and can pull perceived direction (ventriloquism). The visual room itself did not drive externalization in Gil-Carvajal 2016, and Hoppe 2024 found it affected externalization less than distance. Expectation (an auditory room model) and training matter. Front-back confusions fall with training, and gains last for months.

### Cited Findings
- Gil-Carvajal 2016: visual room cues had no effect on externalization, distance or direction; incongruent auditory room cues did. — [Gil-Carvajal et al. 2016](https://www.nature.com/articles/srep37342)
- Hoppe 2024: room visibility strongly affected distance estimates (overestimation without visuals) but not externalization. A visible, movable loudspeaker model improved distance estimates but did not affect externalization. Visual distance capture is asymmetric: sounds behind a visual object are captured more than sounds in front of it (Zahorik 2022). — [Hoppe et al. 2024](https://arxiv.org/pdf/2408.14198)
- Ventriloquism: sound is mislocalized toward a plausible visual stimulus (Jack & Thurlow 1973). Strong visual capture occurs in anechoic conditions (Gardner 1968), but none was found when reverberation was available (Zahorik 2001). — [Hoppe et al. 2024 literature section](https://arxiv.org/pdf/2408.14198)
- Room divergence can be reduced by training, which suggests an expectation-based room model. — [Klein, Werner, Mayenfels 2017 JAES](https://aes.org/publications/elibrary/elibrary-page/?id=18553)
- Training with non-individual HRTFs reduces front-back confusions. Stitt, Picinali & Katz 2019 tracked accommodation for up to 3 months after training. Zahorik et al. found front-back reversal improvements remained 4 months later; Mendonça et al. reported shorter-lasting gains. One home protocol (Poirier-Quinot, Lawless & Katz 2023) used 12 minutes per day for 3 days. **[secondary: snippets]** — [Stitt et al. 2019 (Imperial repository)](https://spiral.imperial.ac.uk/entities/publication/87361cb7-fb31-451d-906e-773c203191a0); [related PMC6355836](https://pmc.ncbi.nlm.nih.gov/articles/PMC6355836); [FA2023 000904](https://dael.euracoustics.org/confs/fa2023/data/articles/000904.pdf)

### Inferences
- A webcam-based app could show a visual "speaker" icon or video at screen centre. That may bias direction frontward (ventriloquism) but should not be expected to fix in-head collapse. Its effect is likely stronger with a dry mix, so there is a tension with adding reverb.
- A short gamified training mode (a few minutes per day, with feedback on front/back targets while head tracking is on) is well supported and cheap.

### Gaps
- No quantitative ventriloquism data for the frontal in-head versus out-of-head dimension was found.
- Exact minutes-to-benefit for front-back training in Stitt 2019 not verified.

## Q7. Headphone and earphone factors, and loudness/distance at the front

### Takeaway
Headphone transfer function compensation, even generic, improves quality, coloration and distance perception compared with no EQ. Individual HpTFs diverge above about 2–4 kHz, the band that also holds pinna front/back cues. No source tied HpTF compensation directly to front-back confusion rates. Externalization increases with simulated distance up to about 3 m, and anechoic or too-loud near sources tend to collapse inward.

### Cited Findings
- Engel, Alon, Robinson & Mehra 2019 (AES Immersive & Interactive Audio; 12 subjects measured, 10 in MUSHRA; open "floating" earbuds on a headband; 45-minute session including about 5 minutes training): generic headphone EQ gave benefits similar to individual EQ for non-individual renderings. Compared with no EQ, it improved overall quality, reduced coloration and improved distance perception. Individual HpEQ curves were similar below 2 kHz and diverged above it, as Pralong & Carlile found. The generic BRIR differed from individual ones by up to 5 dB from 1.5 kHz and up to 15 dB higher up. — [Engel et al. 2019 (PDF)](https://research.facebook.com/file/2997998423773876/The-effect-of-generic-headphone-compensation-on-binaural-renderings-.pdf); [BGU record](https://cris.bgu.ac.il/en/publications/the-effect-of-generic-headphone-compensation-on-binaural-renderin/)
- Pralong & Carlile 1996: large inter-subject HpTF differences above 4 kHz (10 subjects, same headphone), arguing for listener-specific equalization. **[secondary]** — [AES e-lib download 21094 (citing)](https://www.aes.org/e-lib/download.cfm/21094.pdf?ID=21094)
- Naive HpTF inversion degrades binaural content because the HpTF changes on every re-seating. Regularization (less high-frequency gain) is the standard fix. — [Masiero & Fels 2011](https://masiero.fee.unicamp.br/articles/Congress/Masiero,%20Fels_2011_Perceptually%20Robust%20Headphone%20Equalization%20for%20Binaural%20Reproduction.pdf); [Schärer 2009](https://www2.ak.tu-berlin.de/~akgroup/ak_pub/2009/Schaerer_2009_Evaluation_of_Equalization_Methods_for_Binaural_Signals.pdf)
- Distance: in Hoppe 2024, closer frontal sources were less externalized than farther ones, flattening around 3 m. Anechoic sounds can be perceived at "no distance" (in-head). Level and DRR are the dominant (monaural) distance cues for frontal sources at 1–15 m; spectral cues have no effect on distance in that range (Kolarik 2015). — [Hoppe et al. 2024](https://arxiv.org/pdf/2408.14198)
- Gil-Carvajal 2016: distance perception, not direction, is the attribute most affected by room incongruence. — [Gil-Carvajal 2016](https://www.nature.com/articles/srep37342)

### Inferences
- Offer generic HpEQ presets per headphone class (over-ear, IEM, earbuds), regularized and applied to the direct path. This is cheap (one biquad cascade or short FIR) and supported by Engel 2019.
- For frontal sources, default to a virtual distance of about 2–3 m with a moderate DRR rather than 1 m. Let the near-field ILD model act only within about 1 m, since near-field cues mostly affect lateral sources.

### Gaps
- In-ear versus over-ear differences for frontal externalization or front-back rate: no peer-reviewed numbers found.
- The "free-air equivalent coupling" (FEC) literature (Møller) was not retrieved.
- No source linked HpTF compensation directly to front-back confusion rates.
