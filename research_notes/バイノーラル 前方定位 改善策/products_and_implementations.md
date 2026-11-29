# Commercial products and open-source implementations: frontal localization, front-back confusion and frontal externalization on headphones

Scope: what products and libraries do that matters for making frontal sources sound in front; evidence (marketing vs measured); reusability in a browser (Web Audio / AudioWorklet) renderer; licenses.
Context for the reader: our renderer uses SADIE II KU100 HRIRs, image-source early reflections + FDN late reverb, webcam head tracking. Users report a weak front image.

Evidence labels used below: [MKT] = vendor/marketing claim; [REV] = reviewer/user impression; [MEAS] = published measurement or listening test; [DOC] = technical documentation/code.

---

## 1. Apple Personalized Spatial Audio (TrueDepth ear scan) and dynamic head tracking

### Takeaway
Apple personalizes by scanning the user's head and ears with the iPhone TrueDepth (depth) camera, processing on the device, and combines that with head tracking. It does not publish its method, any frontal-specific processing, or measured localization results. Reviewer reports on how much the scan helps are mixed. Nothing here is reusable code. The reusable idea is "a geometry-based personal profile plus head tracking".

### Cited Findings
- Setup needs iOS 16+ and a TrueDepth camera. The user holds the phone about 12 in. in front of the face and turns the head for a front view, then holds the phone out to each side to capture the right and left ears. Audio and visual cues guide the capture. [DOC] — [Apple Support 102596](https://support.apple.com/102596)
- Apple says the phone builds "a representation of your ear and head shape". That profile changes how audio is rendered on AirPods during playback. Camera data is processed on the device, images are not stored, and the profile syncs end-to-end encrypted. [DOC] — [Apple Privacy: Personalized Spatial Audio](https://www.apple.com/legal/privacy/data/en/personalized-spatial-audio/)
- Patent US 12,340,631 B2, "Providing personalized audio" (filed 2 Jun 2023, priority 5 Jun 2022), covers the enrollment flow: feedback on capturing different views of the ear, then playback with the resulting profile. It defines an HRTF and says a personalized profile "may include one or more HRTFs" that account for the user's ear geometry. It does not say how the HRTF is computed (database selection, simulation or neural network). [DOC] — [USPTO gazette US12340631](https://patentsgazette.uspto.gov/week25/OG/html/1535-4/US12340631-20250624.html); [full PDF](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/12340631)
- Related Apple patent: personalized headphone EQ based on headphone properties and user geometry, US11595754B1. This shows Apple treats headphone-to-ear coupling (EQ) as part of personalization, not only the HRTF. [DOC] — [Google Patents US11595754](https://patents.google.com/patent/US11595754)
- Head tracking and spatial audio controls (Fixed / Head Tracked / Off) are documented. [DOC] — [Apple Support 102469](https://support.apple.com/102469)
- TechRadar reviewer heard "minimal improvement" from personalization and guessed his ears might already suit Apple's default. [REV] — [TechRadar opinion](https://www.techradar.com/opinion/i-tried-ios-16s-personalized-spatial-audio-on-my-airpods-and-i-dont-get-the-fuss)
- An AppleVis user found sounds "very up close" with personalization on, but said overhead sounds still seemed to come from the top of the head. Overall the user found it more immersive. [REV] — [AppleVis comment](https://www.applevis.com/comment/191522)

### Inferences
- Apple pairs a geometry-derived personal HRTF with head tracking and (per its patent) a personal EQ. This matches the academic consensus that dynamic cues from head tracking are the strongest fix for front-back reversal. We already have webcam tracking, so tracking latency and accuracy are worth checking before blaming the HRIR set.
- Because users disagree on the benefit, personalization alone does not reliably make the front image strong. See also the JMIR result in section 5: there was no significant front-back difference between own and generic HRTFs.

### Gaps
- No public Apple paper or measurement on frontal localization or front-back confusion rates.
- How the profile maps to an HRTF (selection vs synthesis) is undisclosed. No re-centering or drift details were found for "dynamic head tracking".

---

## 2. Sony 360 Reality Audio (ear-photo personalization) and PS5 Tempest 3D AudioTech (5 presets + listening test)

### Takeaway
Sony uses two different personalization routes. For music (360 Reality Audio) it analyzes photos of the ears and stores a profile in the user's account. On the PS5 it offers 5 preset HRTF profiles plus an in-console listening test in which the user reports where sounds seem to come from. Sony does not publish the test's direction set. Whether it targets front/back or elevation is undocumented. A Sony engineer's comment points to elevation ("ear level") as the main axis that differs between the presets. The PS5 approach (choose among a few presets by perceptual test) is the one most directly copyable in a browser.

### Cited Findings
- 360 Reality Audio: the user takes photos of each ear in the Sony | Headphones Connect / Sound Connect app. The app shoots automatically when it detects the ear, and instructs the user to keep hair off the ears and remove earrings and the headphones. The analyzed ear data is then applied in 360RA-compatible apps "for realistic and immersive sound". [DOC/MKT] — [Sony support article 00233341](https://www.sony.ca/en/electronics/support/articles/00233341)
- The standalone iOS "360 Spatial Sound Personalizer" app builds a profile from ear photos and saves it to the user's Sony account. The App Store rating was 2.1/5 from 31 ratings at the time of the search. [DOC/REV] — [App Store](https://apps.apple.com/us/app/-/id1528698705)
- PS5: Settings > Sound > 3D Audio (Headphones) > "Create Personalized 3D Audio Profile". The user listens to sounds at different positions and angles and answers questions about their position and direction. There are "5 preset settings". If the personalized profile is switched off, the chosen preset is used. [DOC] — [PlayStation support: 3D audio on PS5](https://www.playstation.com/en-us/support/hardware/3d-audio-ps5/)
- Digital Trends describes the PS5 method as a series of audio tests where the user identifies source locations, with no ear or head photos. It quotes a Sony engineer: "Each person hears 3D audio differently, so these settings allow players to adjust sound to a level that's closest to their ear level." It also notes the feature is headphones/earbuds only and is not supported during cloud streaming. [REV/DOC] — [Digital Trends](https://www.digitaltrends.com/?p=3660929)
- In "Road to PS5" (March 2020), Mark Cerny floated future options: "Maybe you'll be sending us a photo of your ear, and we'll use a neural network to pick the closest HRTF in our library", or a video used to build a 3D model and synthesize the HRTF. One report says Sony sampled hundreds of ears to make five preset HRTFs (single-sourced). [MKT/REV] — [TechRadar](https://www.techradar.com/news/ps5-wont-use-dolby-atmos-in-games-and-may-require-you-to-send-sony-a-picture-of-your-ears); [Notebookcheck](https://www.notebookcheck.net/The-PlayStation-5-s-Tempest-3D-audio-engine-is-so-revolutionary-that-Sony-may-ask-you-to-send-a-photo-of-your-ears-for-added-realism.458484.0.html); [Tom's Guide](https://www.tomsguide.com/features/ps5-and-3d-audio-everything-you-need-to-know)
- Sony gaming patents (assigned in the gaming-systems family) describe tournament-style A/B listening tests for HRTF profile selection. In each round the listener picks the better of two HRTFs until an "ultimate winner" remains. Test files are chosen to "highlight common perceptive drawbacks such as front/back discrimination difficulties". [DOC; patent, not evaluation] — [US11865443](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11865443); [US12377347](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/12377347)

### Inferences
- The PS5 design suggests a small, perceptually distinct preset bank (5) plus a short localization questionnaire is a viable consumer UX. The "ear level" comment suggests the presets differ mainly in elevation and spectral coloration cues, which are also the cues behind front/back (cone of confusion).
- The patent's explicit use of front/back discrimination stimuli in pairwise HRTF tournaments is a directly transferable design for a browser "pick the HRTF where the front sounds in front" test.

### Gaps
- No official description of which directions the PS5 test plays (front/back/elevation), how many trials it has, or how answers map to presets. I found no public measurement of its effectiveness.
- No confirmation that Sony's 360RA ear-photo analysis selects from a database versus synthesizes an HRTF.

---

## 3. Dolby Atmos for headphones / Dolby Headphone, Windows Sonic, DTS Headphone:X, THX Spatial Audio, Razer

### Takeaway
These consumer virtualizers use generic, non-personal HRTF/BRIR processing with an added room model. The one documented "front/center"-relevant control is Dolby's per-channel or per-object binaural render mode (Off/Near/Mid/Far). Engineers commonly set front channels to Near, which changes perceived distance and room amount per element. I found no measured comparisons of frontal localization across Dolby, Windows Sonic, DTS and THX. Comparisons online are subjective gaming guides.

### Cited Findings
- The Dolby Atmos Renderer assigns each bed channel and object one of Off / Near / Mid / Far for binaural rendering. Off means no spatial processing. Near/Mid/Far add increasing simulated distance (more room). Mid is the default. [DOC] — [Dolby Atmos Renderer guide (PDF)](https://professional.dolby.com/siteassets/content-creation/dolby-atmos/dolby_atmos_renderer_guide.pdf); [Avid: Creating your Dolby Atmos mix with headphones](https://www.avid.com/resource-center/creating-your-dolby-atmos-mix-with-headphones)
- Practitioner advice: the "mullet" layout puts Near on the front channels, Mid on the sides and Far on overheads and rears. Some engineers use Far on a soloist so the room model does more work. [REV] — [Audient: essential guide to binaural simulation for Dolby Atmos](https://audient.com/?p=59688); [Travsonic](https://www.travsonic.com/what-is-dolby-atmos-binaural/)
- Sources conflict on whether consumer playback honors the render-mode metadata. A 2021 article says it was used only by AC-4 on Android. Another says TIDAL/Amazon AC-4 rendering is nearly identical to the Renderer's binaural output. An Apple developer-forum poster reports Apple's pipeline appears to ignore the metadata (anecdotal). — [Avid (2021)](https://www.avid.com/resource-center/encoding-and-delivering-dolby-atmos-music); [Apple developer forum thread](https://developer.apple.com/forums/thread/832980)
- Dolby patent family on binaural rendering for headphones with metadata processing (EP4421618A2). [DOC] — [Google Patents EP4421618A2](https://patents.google.com/patent/EP4421618A2/de)
- Windows Sonic is free and built into Windows/Xbox. Dolby Atmos for Headphones is paid. DTS Headphone:X is described as having "good directionality" but less low-frequency weight. One guide says none clearly outperforms the others for footsteps. These are subjective, non-measured comparisons. [REV] — [Headphonesty](https://www.headphonesty.com/2021/03/windows-sonic-vs-dolby-atmos-vs-dts/); [Windows Central](https://www.windowscentral.com/xbox-one-dolby-atmos-vs-windows-sonic); [HeadphonesAddict](https://headphonesaddict.com/windows-sonic-vs-dolby-atmos-vs-headphone-dts/)
- A Head-Fi forum post about Creative SBX (a different virtualizer) says the modelling gets "squashed, especially the Center channel" in one mode. This is anecdotal evidence that center/front handling is a known weak spot in virtualizers. [REV] — [Head-Fi gaming guide thread](https://www.head-fi.org/threads/mad-lust-envys-headphone-gaming-guide-8-18-2022-ifi-go-blu-review-added.534479/page-3084)
- THX Spatial Audio (licensed by Razer) comes as a Synapse version tuned for Razer headsets and as a virtual audio driver app for any headphones. It has per-headphone selection or configuration. I found no personal HRTF measurement. [DOC] — [Razer support: THX Spatial Audio variants](https://mysupport.razer.com/app/answers/detail/a_id/4657); [Windows Central review](https://www.windowscentral.com/razer-thx-spatial-audio-review)
- Audioscenic's technology, with THX, is used in speaker beamforming (crosstalk cancellation with head tracking) in the Razer Leviathan V2 Pro soundbar, not in headphones. [DOC/MKT] — [Razer Beamforming Surround](https://www.razer.com/mena-en/technology/razer-beamforming-surround-sound); [What Hi-Fi](https://www.whathifi.com/us/news/razers-new-soundbar-features-thx-spatial-audio-and-dynamic-head-tracking)

### Inferences
- Dolby's Near/Mid/Far idea maps onto our renderer as a per-source direct-to-reverberant / early-reflection amount. Giving frontal sources more early reflections or room ("Mid/Far"-like) or less ("Near") is a cheap experiment to test which helps externalization. A related academic title (H. Lee, I3DA) studies the effect of DRR on front-back confusion: [Zenodo PDF](https://zenodo.org/records/5728223/files/HLee_I3DA_DRR%20on%20F-B%20confusion.pdf). I did not read the content, so the report writer should not quote its findings.
- Consumer virtualizers mostly hide front weakness with room modeling and headphone EQ presets rather than solving it.

### Gaps
- No technical documentation found for Windows Sonic's or DTS Headphone:X's HRTF, room or center processing. No published listening-test comparisons of frontal localization among these products. Dolby's consumer "Dolby Headphone" legacy algorithm details (room model) were not retrieved.

---

## 4. Smyth Realiser A8/A16: personal BRIR (PRIR) with in-ear mics, head tracking and personal headphone EQ

### Takeaway
The Realiser's reputation for front externalization rests on three things measured on the listener: (1) a personal room response (PRIR) recorded with mics in the listener's own ears, in a real room, at several head angles; (2) a personal headphone EQ (HPEQ) measured with the same in-ear mics; (3) head tracking that interpolates between the measured look angles. This removes HRTF mismatch, room mismatch and headphone-coupling mismatch at once. Users still report that generic BRIRs are clearly inferior to their own PRIR. There are no formal published measurements. The evidence is reviews and forum reports.

### Cited Findings
- SOS A8 review (Mike Senior): generic binaural products (averaged HRTFs or a choice of a few sets) gave the reviewer no convincing result. "The perceived realism of any binaural recording will vary dramatically between listeners." The Realiser measures each user with in-ear mics, producing personal PRIR and HPEQ files. [REV] — [Sound On Sound: Smyth Research Realiser A8](https://www.soundonsound.com/reviews/smyth-research-realiser-a8)
- Same review: an IR head tracker keeps the virtual room fixed. During sampling, tracking records the exact head angle at each of three "look angles". Playback interpolates between them and tracks only within ±30°. [REV/DOC] — [Sound On Sound A8](https://www.soundonsound.com/reviews/smyth-research-realiser-a8)
- HPEQ: the headphone response is measured with the in-ear mics and inverted into a 32-band EQ. Because the mics cannot capture ear-canal resonance, the user refines it by ear (0.5 dB steps, ±9.5 dB). A per-band noise A/B against the real speaker is provided. [REV/DOC] — [Sound On Sound A8](https://www.soundonsound.com/reviews/smyth-research-realiser-a8)
- The reviewer often lifted an earpiece to check whether he was hearing headphones or speakers. He called the rear imaging "utterly uncanny". He gave no frontal-specific detail. [REV] — [Sound On Sound A8](https://www.soundonsound.com/reviews/smyth-research-realiser-a8)
- A16 owner review: you can start with the supplied BRIRs, but "optimum results ... can only be achieved by taking your own PRIR measurements". [REV] — [Head-Fi A16 showcase review](https://www.head-fi.org/showcase/comments/1015/)
- Forum disagreement: one user calls head tracking "a bit of a gimmick" next to a tonally correct, open-ear-canal measurement. Smyth guidance says a ±30° range of look angles is best for usability and tracking resolution. One user reported a studio Atmos PRIR sounding like a headphone mixdown, which Smyth could not reproduce (anecdotal). [REV] — [Head-Fi A16 thread](https://www.head-fi.org/threads/smyth-research-realiser-a16.807459/page-809); [Head-Fi A16 thread p.917](https://www.head-fi.org/threads/smyth-research-realiser-a16.807459/page-917)
- A16 price was about USD 4000 at review time (2021). [REV] — [Audiophile Heaven](https://www.audiophile-heaven.com/2021/05/smyth-a16-realiser-headstand-dac-amp-3d-stage-for-everyone.html)

### Inferences
- The forum point that a "tonally correct" measurement matters more than tracking suggests headphone-to-eardrum equalization (HPEQ) is a large, often overlooked factor in front externalization. A KU100-based renderer played over uncompensated consumer headphones lacks both personal HRTF and correct headphone EQ. Offering headphone-model EQ (cf. dearVR's 50 headphone profiles, section 5) or a user-adjustable broadband "presence" EQ is a plausible browser analogue.
- The ±30° look-angle approach shows that a few measured or rendered BRIR angles plus interpolation suffice for frontal stability under small head movements. This matches webcam tracking range.
- Front externalization in the Realiser also benefits from rendering a real room (PRIR includes the room), which supports keeping image-source reflections and the FDN for frontal sources.

### Gaps
- No peer-reviewed measurement of Realiser frontal localization or externalization was found. No SOS review of the A16 was found.

---

## 5. Pro monitoring and personalization products: Waves Nx, dearVR MONITOR, Embody Immerse, Genelec Aural ID, Audioscenic, SONICOM-based personalization

### Takeaway
Commercial "virtual studio" plug-ins combine (a) a room model, (b) head tracking (webcam ±30° or IMU), (c) headphone-model compensation, and (d) for Embody and Genelec, a personal HRTF from an ear photo (Embody) or a 360° head video plus BEM simulation (Genelec, SOFA export). dearVR explicitly markets head tracking as improving front-back localization. The only frontal-externalization impression found is a SOS review of Embody saying sources felt "in front of me rather than inside my head". Academic evaluations show personalization does not automatically fix front-back confusion.

### Cited Findings
- Waves Nx Virtual Mix Room recreates a studio room on headphones with real-time head tracking. A webcam tracks ±30° only; the Bluetooth Nx Head Tracker tracks 360°. Users enter personal head measurements (head modeling) and set the sweet spot. [MKT/DOC] — [Waves Nx Head Tracker](https://www.waves.com/hardware/nx-head-tracker); [Waves Nx + Head Tracker](https://www.waves.com/hardware/nx-virtual-mix-room-nx-head-tracker); [Waves Nx troubleshooter](https://www.waves.com/support/nx-virtual-mix-room-plugin-troubleshooter)
- SOS: headphone room simulation usually stops being convincing as soon as the head moves, which is why Nx tracking matters. [REV] — [Sound On Sound: Waves Nx](https://www.soundonsound.com/reviews/waves-nx)
- Abbey Road Studio 3 (Nx) has no forward/back head-tracking translation and fixed speaker positions. [REV] — [MusicRadar](https://musicradar.com/reviews/waves-abbey-road-studio-3)
- dearVR MONITOR has AMBIENCE (diffusion/room liveliness) and FOCUS controls. FOCUS reduces spectral coloration using the patented Sennheiser AMBEO "Clarity" algorithm. It has headphone compensation for the 50 most-used studio headphones and 11 acoustic environments. [MKT] — [Dear Reality: dearVR MONITOR](https://www.dear-reality.com/pages/dearvr-monitor-and-mir-pro-3d); [Sennheiser newsroom](https://newsroom.sennheiser.com/your-perfect-control-room-in-a-snap-350601)
- A 2024 dearVR MONITOR update added OSC head tracking, which Dear Reality says improves front-back localization. [MKT] — [Dear Reality blog: dearVR MONITOR updated](https://www.dear-reality.com/blogs/overview/dearvr-monitor-a-revolutionary-audio-experience-got-updated)
- Embody Immerse derives a personal HRTF from one smartphone photo of the ear, processed on Embody's server. One licence covers 5 user HRTFs. It is only heard through a room-tuned rendering, with no generic-HRTF option. The format is proprietary. [REV] — [Sound On Sound: Embody Immerse Virtual Studio](https://www.soundonsound.com/reviews/embody-immerse-virtual-studio?amp)
- SOS Embody review: individual sources "definitely felt as though they were in front of me rather than inside my head". [REV] — [Sound On Sound: Embody Immerse Virtual Studio](https://www.soundonsound.com/reviews/embody-immerse-virtual-studio?amp)
- Embody Immerse Gaming builds a personalized "360 sound field" from the game's multichannel audio and an ear photo. [MKT/REV] — [Notebookcheck hands-on](https://www.notebookcheck.net/Embody-Immerse-Gaming-HIVE-spatial-audio-software-hands-on.552294.0.html); [Techaeris](https://techaeris.com/2021/08/06/immerse-gaming-hive-review-bring-spatial-audio-any-headset/)
- Genelec Aural ID pipeline: a 360° smartphone video of head, ears, shoulders and upper torso, plus ear photos with a ruler for scale; photogrammetry builds a mesh; BEM is solved for 836 far-field directions; an HRIR/HRTF is delivered at several sample rates. Genelec claims it "restores externalisation" but cites no listening tests. [DOC/MKT] — [Genelec blog: How is your Aural ID created](https://www.genelec.com/-/blog/how-is-your-own-aural-id-hrtf-profile-created)
- SOS: an Aural ID subscription allows download in SOFA format, so it can be used in other renderers. Processing takes up to 2 days. Price was about €500 + VAT for the profile. [REV] — [Sound On Sound: Genelec Aural ID](https://www.soundonsound.com/reviews/genelec-aural-id)
- Evidence that personalization alone may not fix front-back:
  - JMIR Serious Games 2020: 39 subjects rated own (individualized) vs non-individualized HRTFs on 5 perceptual qualities in an audiovisual VR scene. Ratings differed significantly on all qualities except front-back position. [MEAS] — [JMIR Serious Games 2020;8(3):e17576](https://games.jmir.org/2020/3/e17576/XML)
  - A 2026 arXiv preprint using SONICOM photogrammetry reports that its synthesized HRTFs had higher quadrant error, poorer elevation and more front-back confusions than measured HRTFs. [MEAS] — [arXiv 2603.24104](https://arxiv.org/html/2603.24104v1)
- A 2023 Forum Acusticum paper selected 40 SONICOM HRTFs and evaluated non-individual HRTF selection via a localization test and a quality assessment against individual HRTFs. [MEAS] — [Forum Acusticum 2023 paper 000489](https://dael.euracoustics.org/confs/fa2023/data/articles/000489.pdf)

### Inferences
- The products converge on the same stack: room model + head tracking + headphone EQ + (optionally) a personal HRTF. Our renderer already has room + tracking. The missing parts are headphone compensation and HRTF choice.
- dearVR's FOCUS control, which reduces coloration, is conceptually a blend toward a less colored, diffuse-field-equalized response. This suggests exposing a user "coloration / focus" control (e.g., blending diffuse-field EQ strength) could help users who find the KU100 front timbre unnatural.
- Photo or scan-based personalized HRTFs (Embody, Genelec, Mesh2HRTF) are not practical inside a browser pipeline. Aural ID SOFA output could be loaded by a user who owns one.

### Gaps
- No measured frontal-localization data for Waves Nx, dearVR, Embody or Aural ID. No technical detail on Sennheiser "Clarity". Audioscenic is speaker-based (crosstalk cancellation), so it is not applicable to headphones.

---

## 6. Open-source libraries: Steam Audio, Resonance Audio, 3D Tune-In / BRT, SPARTA / SAF, IEM BinauralDecoder (MagLS), Mesh2HRTF, Omnitone, JSAmbisonics

### Takeaway
Several permissively licensed libraries exist. Omnitone (Apache-2.0, SADIE filters), Resonance Audio (Apache-2.0, archived 2023, SADIE-based), Steam Audio (Apache-2.0, custom SOFA) and JSAmbisonics (BSD-3, SOFA via JSON, browser-native) can be reused in a browser project. 3D Tune-In/BRT, SPARTA and IEM are GPLv3, so their code can only be ported into a GPLv3 (or commercially relicensed) project. Their techniques (ITD customization by head circumference, near-field ILD correction, MagLS, diffuse-coherence constraint) can be reimplemented. Ambisonics-based binaural rendering (Resonance, Omnitone, IEM) is documented to produce front-back confusion at 0°, especially with dummy-head HRTFs and low order. Direct HRIR convolution with interpolation is better for frontal accuracy.

### Cited Findings
**Steam Audio (Valve)**
- The complete SDK source is Apache-2.0. Point and Ambisonic sources can be spatialized with any user-specified HRTF in SOFA format (SimpleFreeFieldHRIR convention, restricted subset). This is intended for public datasets or personalized HRTFs. [DOC] — [Steam Audio programmer's guide](https://valvesoftware.github.io/steam-audio/doc/capi/guide.html); [Steam Audio site](https://valvesoftware.github.io/steam-audio)

**Google Resonance Audio / Omnitone**
- Resonance Audio is Apache-2.0, depends on SADIE binaural measurements, and was archived (read-only) on 11 Nov 2023. Binaural method paper: Gorzel et al., AES 2019, "Efficient Encoding and Decoding of Binaural Sound with Resonance Audio". [DOC] — [GitHub resonance-audio](https://github.com/resonance-audio/resonance-audio)
- Omnitone is FOA/HOA (up to 3rd order) ambisonic-to-binaural rendering in Web Audio using native GainNode and ConvolverNode, with HRTFs based on the SADIE binaural filters. Apache-2.0 (license seen in forks, copyright Google 2016). [DOC] — [Google Open Source Blog: Omnitone](https://opensource.googleblog.com/2016/07/omnitone-spatial-audio-on-web.html); [GitHub GoogleChrome/omnitone](https://github.com/GoogleChrome/omnitone); [npm omnitone](https://www.npmjs.com/package/omnitone)
- Ambisonic binaural front-back evidence: one study found Zylia and Ambeo recordings both showed front/back confusion for a 0° source. It attributed this partly to the dummy-head HRTF in the (IEM) Binaural Decoder. Generic HRTFs in decoders are linked to front-back and up-down confusion. [MEAS] — [Applied Sciences 9(13):2618 (White Rose PDF)](https://eprints.whiterose.ac.uk/147962/1/applsci_09_02618.pdf)
- A 2023 study found smaller azimuth errors for 3rd-order than 1st-order Ambisonics, with significant elevation errors at both orders and no significant difference among 4 binaural decoders. [MEAS] — [Forum Acusticum 2023 paper 001103](https://dael.euracoustics.org/confs/fa2023/data/articles/001103.pdf)
- A binaural SELD study reports increased front-back confusion in the binaural condition versus 4-channel. [MEAS] — [arXiv 2309.13343](https://arxiv.org/pdf/2309.13343)

**3D Tune-In Toolkit and BRT Library (SONICOM)**
- The 3D Tune-In Toolkit is an open-source C++ binaural spatializer under GPLv3, with commercial licenses offered. Features: ITD customization from the listener's head circumference applied to the HRTF; near-field ILD correction from a spherical head model for sources closer than the HRTF measurement distance; far-field air-absorption low-pass; ITD as a separate delay. [DOC] — [Cuevas-Rodríguez et al., PLOS ONE 2019 (PMC6411112)](https://pmc.ncbi.nlm.nih.gov/articles/PMC6411112); [3dti_AudioToolkit mirror](https://github.com/pengdu/3dti_audiotoolkit)
- A Unity HRTF-selection game built on 3D Tune-In has players indicate perceived directions and suggests the best-matching HRTF set. [DOC] — [3D Tune-In (2018) project page](https://pyrapple.github.io/pages/3dti.html)
- The BRT Library (Binaural Rendering Toolbox) was developed in SONICOM and includes the 3D Tune-In algorithms in a new modular architecture. It supports near-field simulation, dynamic HRTF swapping, headphone-compensation filters and convolution engines. GPLv3-or-later. [DOC] — [BRT documentation](https://grupodiana.github.io/BRT-Documentation); [BRT Library docs](https://grupodiana.github.io/BRT-Documentation/library); [Forum Acusticum 2025 BRT v2 paper](https://dael.euracoustics.org/confs/fa2025/data/articles/000605.pdf)
- PlugSonic, a web and mobile binaural platform from the same group, does its audio processing with the Web Audio API and the 3D Tune-In Toolkit. The abstract does not confirm an HRTF selection UI or a license. [DOC] — [arXiv 2008.04638](https://arxiv.org/abs/2008.04638)

**SPARTA (Spatial_Audio_Framework-based plug-ins)**
- Binauraliser: interpolated-HRTF convolution with a SOFA loader and OSC head tracking. BinauraliserNF adds near-field proximity shelving filters. AmbiBIN offers LS, SPR (virtual loudspeakers), Time-Alignment and MagLS decoding, with an optional diffuse-coherence covariance constraint. The default HRIR is an 836-point KEMAR simulation. Code is GPLv3. Plug-in binaries may be used commercially. [DOC] — [SPARTA suite docs](https://leomccormack.github.io/sparta-site/docs/plugins/sparta-suite)
- General background on diffuse-field equalization of binaural Ambisonic rendering (McKenzie et al.). [DOC/MEAS] — [Applied Sciences 8:1956 (White Rose)](https://eprints.whiterose.ac.uk/137505/1/applsci_08_01956.pdf)
- A patent on "HRTF pre-processing" describes a perceptually transparent simplification that keeps magnitude and removes or modifies high-frequency phase. [DOC] — [US12432517](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/12432517)

**IEM Plug-in Suite BinauralDecoder**
- It renders Ambisonics to binaural with MagLS (no virtual loudspeakers) using pre-processed HRTFs. GPLv3 (file headers). [DOC] — [GitHub tu-studio/IEMPluginSuite](https://github.com/tu-studio/IEMPluginSuite); [Debian source PluginProcessor.cpp](https://sources.debian.org/src/iem-plugin-suite/1.15.0-3/BinauralDecoder/Source/PluginProcessor.cpp)

**Mesh2HRTF**
- Numerical HRTF from 3D head meshes, using the NumCalc BEM solver (collocation, Burton-Miller). Sources disagree on the license: SourceForge lists LGPLv3, while the changelog says the license changed to EUPL 1.2 at v0.5.0 (July 2022). [DOC] — [GitHub Any2HRTF/Mesh2HRTF](https://www.github.com/Any2HRTF/Mesh2HRTF); [Mesh2HRTF history](https://mesh2hrtf.readthedocs.io/en/latest/history.html); [SourceForge](https://sourceforge.net/projects/mesh2hrtf)

**JSAmbisonics (browser)**
- Web Audio FOA/HOA (up to 3rd order) library, BSD-3-Clause. Its binaural decoder uses user HRTF filters, falling back to two opposing cardioids. HRTFs come from SOFA converted to JSON (`sofa2json.py`) via HRIRloader_local, or IRCAM JSON via HRIRloader_ircam. Browsers reliably handle multichannel files only up to 8 channels, so HOA uses split 8-channel files. [DOC] — [GitHub polarch/JSAmbisonics](https://github.com/polarch/JSAmbisonics); [IASS 2016 paper](https://www.york.ac.uk/sadie-project/IASS2016/IASS_Papers/IASS_2016_paper_16.pdf)

### Inferences
- For frontal precision, direct HRIR convolution (object-based) is preferable to low-order Ambisonics, because Ambisonics smears the spectral pinna cues that resolve front and back.
- Techniques worth porting (re-implemented, not GPL code):
  - ITD scaling to the user's head circumference (3D Tune-In)
  - near-field ILD correction (3D Tune-In, BinauraliserNF)
  - diffuse-field equalization of the HRIR set (McKenzie)
  - dynamic HRTF swapping so a user can A/B sets (BRT)
- Permissively licensed browser-reusable assets: Omnitone (Apache-2.0), JSAmbisonics (BSD-3), Steam Audio (Apache-2.0, C++, needs a WASM build), Resonance Audio (Apache-2.0, archived).

### Gaps
- I did not retrieve 3D Tune-In's own localization or front-back results; the PLOS ONE paper reports performance metrics, not listener localization.
- SPARTA docs did not list diffuse-field EQ or phase-simplification options for Binauraliser. Those may exist in the SAF code (`saf_hrir` module), but this is unverified.
- No Resonance- or Omnitone-specific localization evaluation was found.

---

## 7. Web demos and tools for choosing among HRTFs in the browser

### Takeaway
I found no mature public browser tool that lets a user choose the HRTF whose front sounds most frontal. What exists: research prototypes (DOMISO tournament selection; Geronazzo's pinna-image-guided selection, a Matlab tool), the HOBA-VR framework (Web Audio, custom HRTFs, but selection is done in Matlab), PlugSonic (Web Audio + 3D Tune-In), a Unity HRTF-selection game, and Sony's patented A/B tournament using front/back stimuli. The tournament design plus JSAmbisonics or Omnitone-style SOFA-to-buffer loading is the practical blueprint.

### Cited Findings
- The DOMISO method lets subjects choose their most suitable HRTFs from a database by tournament-style listening tests. [MEAS/DOC] — [Geronazzo et al., DAFx 2017](https://www.research.unipd.it/bitstream/11577/3256701/1/geronazzo_dafx17.pdf)
- The HOBA-VR framework renders spatial audio in Firefox via the W3C Web Audio API with custom HRTFs. HRTF selection uses a separate Matlab tool guided by a 2D pinna image. The same work describes a roughly 10-minute VR screening test of selection effectiveness. [DOC] — [Geronazzo et al., AES 2018](https://avanzini.di.unimi.it/downloads/publications/geronazzo_aes18.pdf); [Geronazzo ISMAR 2018](https://air.unimi.it/bitstream/2434/619641/2/geronazzo_ismar18.pdf)
- Sony patents describe A/B tournament HRTF selection with test files emphasizing front/back discrimination. [DOC] — [US11865443](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11865443)
- A study of non-individualized HRTFs (HKUST group) reports that letting listeners choose between alternative front and back renderings reduced localization error by 22%, and 65% of listeners reduced their front-back confusion rate. (Verified via search summary only, not full text.) [MEAS] — [Ngan/So et al., Ergonomics, HKUST PDF](https://www.ieda.ust.hk/dfaculty/so/pdf/Ngan-et-al-2010-Ergonomics.pdf)
- A survey of 3D audio in the browser exists and can be consulted for web implementations. [DOC] — [McArthur et al., "A survey of 3D audio through the browser" (Greenwich)](https://gala.gre.ac.uk/id/eprint/35842/7/35842_McARTHUR_A_survey_of_3D_audio.pdf)

### Inferences
- The HKUST result (choosing between front/back alternatives cuts front-back confusion for most listeners) directly supports building a browser test: play a frontal source rendered with N candidate HRTFs (or front vs back pairs) and let the user pick the one that sounds most "in front". A short tournament (e.g., 8 → 4 → 2 → 1) is feasible.
- A short list of 5–8 perceptually diverse HRTFs (cf. PS5's 5 presets) keeps download size and test time small.

### Gaps
- I did not find or verify a live URL for a 3D Tune-In web demo with HRTF selection, or for a "Who's your HRTF"-type web tool. PlugSonic's HRTF options and license are unverified.

---

## 8. HRTF datasets commonly used for selection: size, license, SOFA, browser suitability

### Takeaway
For a browser selection test with a redistributable bundle, the best options are:
- SONICOM (MIT, 200–300 measured subjects, plus synthetic HRTFs and 3D scans)
- HUTUBS (CC BY, 96 entries)
- SADIE II (Apache-2.0, 20 subjects incl. KU100/KEMAR)
- ARI (CC BY-SA 3.0 per an older page, about 97–250+ subjects)
- CIPIC (described as public domain, 45 subjects)

The Tohoku RIEC database (105 subjects, mostly Japanese, 48 kHz SOFA) is the most relevant for Japanese listeners, but it is non-profit academic only. Commercial use needs prior permission, and modified data may not be redistributed. That rules out shipping converted or trimmed RIEC files publicly without permission.

### Cited Findings
**RIEC (Tohoku University)**
- 105 subjects (210 ears), 865 directions per ear: azimuth at 5° steps, elevation from −30° to +90° (page wording: "30 to 90 degrees") at 10° steps. Anthropometric data is available for 39 subjects. [DOC] — [RIEC HRTF index](https://www.riec.tohoku.ac.jp/pub/hrtf/index.html)
- Format: SOFA, 48 kHz, downloadable per subject (sub001–sub105) or as an "All subjects" zip, with STL head meshes for a subset. Subject 046 is a SAMRAI dummy head and 080 is KEMAR. The source distance at 90° elevation was corrected from 1.0 m to 1.5 m for data published before 18 Nov 2022. [DOC] — [RIEC download page](https://www.riec.tohoku.ac.jp/pub/hrtf/hrtf_data.html)
- Terms:
  - free "for non-profit academic purposes", with "no restrictions on use in research, academic and educational activities"
  - users must cite the web page and Watanabe et al., "Dataset of head-related transfer functions measured with a circular loudspeaker array," Acoust. Sci. & Tech. 35(3), 159–165 (2014)
  - modified data may not be opened to others, even with citation
  - "Commercial use of this data is prohibited without our prior permission"
  - © 2013 Tohoku Univ. RIEC; contact hrtf@riec.tohoku.ac.jp

  [DOC] — [RIEC HRTF index](https://www.riec.tohoku.ac.jp/pub/hrtf/index.html); [RIEC download page](https://www.riec.tohoku.ac.jp/pub/hrtf/hrtf_data.html); [paper record (CiNii)](https://cir.nii.ac.jp/crid/1390282680065634816)

**SONICOM HRTF dataset (Imperial College)**
- The original release had 200 subjects; the extended release has 300 measured subjects plus 200 synthetic HRTFs, 3D scans and Mesh2HRTF-simulated HRTFs. MIT license. SOFA files per subject (e.g., HRIR_SONICOM_44100.sofa, HRIR_SONICOM_48000.sofa), downloadable via the Imperial transfer portal. One Imperial repository entry says "120 subjects" for the 2023 JAES paper, which conflicts with the other figures. [DOC] — [arXiv 2507.05053 (Extended SONICOM dataset + Spatial Audio Metrics toolbox)](https://arxiv.org/html/2507.05053v2); [SONICOM outputs](https://www.imperial.ac.uk/sonicom/outputs/); [AUDITORY list release note](https://auditory.org/postings/2023/205.html); [Imperial Spiral entry](https://spiral.imperial.ac.uk/entities/publication/4499f507-7469-4176-8245-13f0e40d179d)

**HUTUBS (TU Berlin)**
- 96 entries. Subjects 1 and 96 are repeated FABIAN dummy measurements; 22 and 88 are a repeated human subject. HRIRs and headphone IRs are provided in SOFA. CC BY license. [DOC] — [HUTUBS description (core.ac.uk)](https://core.ac.uk/download/199376956.pdf)

**ARI (Austrian Academy of Sciences)**
- More than 250 subjects per ARI. One table lists 97 subjects with 1550 directions (likely a subset). An older (2014) ARI page states CC BY-SA 3.0. Current terms are unverified. [DOC] — [ARI HRTF database](https://www.oeaw.ac.at/isf/hrtf); [ARI SOFA page](https://projects.ari.oeaw.ac.at/research/experimental_audiology/hrtf/database/hrtfItESOFA.html)

**CIPIC (UC Davis)**
- 45 subjects, 25 azimuths × 50 elevations, with anthropometry. Described as public domain. [DOC] — [CIPIC (eScholarship)](https://escholarship.org/uc/item/3d10j9jw)

**SADIE II (York)**
- 20 subjects including KU100 and KEMAR, HRIRs and BRIRs in WAV and SOFA, Apache-2.0 (credit required). The current version is V2-1, which fixes erroneous azimuth values in the HRIRs. Our renderer should use V2-1 to avoid azimuth errors that could shift the front. [DOC] — [SADIE II Database](https://york.ac.uk/sadie-project/database.html); [Zenodo SADIE II V2-1 README](https://zenodo.org/records/10886409/files/SADIE%20II%20V2-1%20README.pdf); [York dataset page](https://pure.york.ac.uk/portal/en/datasets/sadie-virtual-loudspeaker-database/)

**Tool support**
- Steam Audio, SPARTA and JSAmbisonics all load SOFA. JSAmbisonics needs SOFA-to-JSON conversion for the browser. [DOC] — [Steam Audio guide](https://valvesoftware.github.io/steam-audio/doc/capi/guide.html); [JSAmbisonics](https://github.com/polarch/JSAmbisonics)

### Inferences
- Browser suitability: pre-convert a curated subset (e.g., 8–16 subjects, only the frontal/rear test directions plus our render grid) from SOFA to compact Float32 binary or JSON. MIT, CC BY, Apache and public-domain sets allow redistributing converted subsets with attribution. ARI's CC BY-SA requires share-alike for derived data.
- RIEC: the "no opening of modified data" clause forbids hosting a converted subset publicly. Options are (a) ask permission at hrtf@riec.tohoku.ac.jp, (b) let users download the original SOFA files themselves and parse them client-side (needs an HDF5/SOFA reader in JS/WASM), or (c) use it only for internal academic evaluation.
- It would be worth checking whether SADIE II V1 vs V2-1 is used: the azimuth-value fix in V2-1 could plausibly matter for frontal precision.

### Gaps
- Exact SOFA conventions and grid details for each dataset were not verified (e.g., whether RIEC SOFA uses SimpleFreeFieldHRIR). The current ARI license and CIPIC SOFA license text are unverified. There are conflicting SONICOM subject counts (120 / 200 / 300). The ITA (RWTH Aachen) dataset was not researched. I found no evidence on whether Japanese listeners do better with RIEC than with Western datasets.
