<!-- bip:project:start -->
# Origami Lab

[简体中文](README.md)

Track the four corners of a square through a complete fold. The first model is a traditional paper crane. The lab includes an ideal fold tutorial, a thickness experiment and a three-station desktop machine layout. The tutorial UI is in Chinese.

**Current status**　The [18-step tutorial](specs/KINEMATICS.md) demonstrates an ideal fold from a square to a crane with spread wings. The virtual line processed two trial sheets and produced zero finished cranes. The machine has yet to be built or tested.

- [Step 9](specs/BATCH.md) uses a 150 mm square with an assumed thickness of 72 μm. Before turnover, the paper edge is still about 23.62 mm from its target. The [independent closure check](specs/BRACE.md) blocks turnover.
- [Step 17](specs/C17.md) simulates the inside reverse fold on a neck sample covering 13.82% of the original sheet. A full-sheet beak fold remains unverified.

## Desktop line

The tutorial links to a [two-sheet run](specs/BATCH.md) at `?mode=line&batch=1&run=1`. The first trial sheet remains on the far support while the second is picked and deposited on the near support. Use `&drop=2` to see the second delivery. Petal closure and head forming remain unverified. [Assembly, five fit samples and event logs](public/line/C14.zip). [Passive bend fixtures and blank data sheet](public/line/paper-kit.zip).

<details>
<summary>Single-sheet runs, station experiments and earlier CAD bundles</summary>

Open `?mode=line&auto=1&run=1` to follow a sheet from the magazine through thickness screening, transfer, folding trials, pickup and unloading. The output is a test sheet. Petal closure, reverse forming and the beak remain unfinished. [Feeder assembly and three trial STLs](public/line/A01.zip).

Open `?mode=line&auto=1&output=1&run=1` for [automatic unloading](specs/OUTPUT.md). Four spring supports take the load before the jaws open. Reset and select a friction coefficient of 0.10 to see the stop before release. The sheet retains its prescribed shape. The drawer must be cleared between trials. [Full STEP assembly and three fit-test STLs](public/line/C13.zip).

Open `?mode=line&inspect=1&draw=3&run=1` to see the [centre grip](specs/BRACE.md) extend between the rollers, pinch one layer and release after both traction strokes. Add `&slip=1` to trigger a low-friction stop. Loads are local estimates for individual moves. Petal closure remains incomplete. [392-solid assembly, three fit samples and travel tables](public/line/B09-brace.zip).

Open `?mode=line&inspect=1&draw=2&run=1` for [alternating edge traction](specs/ALTERNATE.md). The right stem moves first, then the left. All eight probes retain their layer order. Edge offset falls from 10.08 to 8.86 mm and the largest combined air gap from 5.50 to 3.80 mm. Turnover remains blocked. [Three assembly poses, fit samples and motion data](public/line/B09-alternate.zip).

Open `?mode=line&inspect=1&draw=1&run=1` for the [two-head traction trial](specs/DRAW.md). Four pairs of clamps follow the sheet. Each edge moves inward by 2.26 mm, leaving a 10.08 mm offset. The interlock prevents turnover. Suction and slip remain unverified. [Installed STEP and two fit-test STLs](public/line/B09-draw.zip).

Add `&double=1` to try a [double pick](specs/FEEDER.md). A 144 μm reading blocks travel to the press. The virtual gauge uses the selected ply count. Real separation and sealing remain untested.

Open `?mode=line&auto=1&seal=1` for the [side pickup preflight](specs/PREFORM.md). Both slides move 1.35 mm lower. Predicted local compression around the front lips ranges from 0.149 to 2.281 mm. Reset, set travel to 2.0 mm and select 直达侧吸 to see the stop before descent. Travel of 2.5 mm is assumed. Sealing remains untested. [Height gauge, travel and assemblies](public/line/B07.zip).

Open `?mode=line&inspect=1&load=1` for the [moving load response](specs/NIP.md). At the same carriage position, the largest of four fixed air columns decreases by up to 14.21 μm. Removing the extra force restores the guided shape.

Open `?mode=line&inspect=1&roll=1` and select 继续 for the [26 mm rolling pass](specs/NIP.md). Four clamps hold the sheet as the opposed crowned wheels advance. Estimated wheel rotation follows the moving paper and allows lateral slip. Select P-305 to simulate a stalled wheel.

Open `?mode=line&inspect=1&probe=1` at the peak of the [elastic probe](specs/NIP.md). The upper tips move a further 40 μm with the jaws and lower fork fixed. A whole-sheet linear shell model predicts a reduction in the largest summed air gap from 6.164 to 6.128 mm. Releasing this increment restores the original gap. The material and pad stiffnesses remain uncalibrated.

Open `?mode=line&inspect=1&press=1` for the position just before the probe. Reset, select 直达压合, then 继续 to replay insertion, support, compression and withdrawal. The nominal wheel gap starts at 10.49 mm and ends at 4.95 mm on the existing sheet trajectory. The response to applied force remains unverified. [Press assemblies and printable crosspiece](public/line/B10-installed.zip).

To inspect step 9, open `?mode=line&inspect=1`, select 直达收边, then 继续. The four grippers follow the same sheet through [382 extra strokes](specs/CLOSING.md). The edge moves from 23.62 to 12.34 mm off centre. All four probes see the intended layer order, but the worst summed air gap is still 6.16 mm. Inspection blocks the flip. The commissioning cycle below uses the earlier specimen for the B and C handoffs.

Open `?mode=line&auto=1` locally and press 启动整线 to run the [virtual sequence](specs/COMMISSION.md). The sample moves from A through B to C. The C probe approaches the actual simulated sample before a four-point gripper lifts it 46 mm and carries it 250 mm to the receiving drawer. The neck and beak motions still run empty. Suppress any of 150 virtual inputs to test where the sequence stops. Export the event log as CSV.

Open `?mode=line&take=1` for the [four-point handoff](specs/TAKE.md). The partially folded sheet stays clamped for inspection while the empty tray returns.

Open `?mode=line&edge=1` to [replay the paired suction stroke](specs/BRIDGE.md). With the ball supporting the tip, the gap between edge midpoints drops from 83.43 to 81.33 mm. The trial stops near a 45° contact slope. Sealing and folding force remain unverified.

Open `?mode=line&curl=1` for the [reverse-side ball stroke](specs/BRIDGE.md). The tip rises 29.73 mm. The transverse crease is held fixed during this trial. Return assumes the sheet follows the retreating tool.

Open `?mode=line&transfer=1` to inspect the detachable fork, the loaded 280 mm move and the C probe clearance. [Assembly and bore coupon](public/line/B10-installed.zip).

Open `?mode=line` for manual inspection. Append `&station=B` for the single-ply lift or `&station=C` for the beak. Paper poses are kinematic targets. Tool contact and automated folding of physical sheets remain unverified.

Open `?mode=line&preform=1` for side pulls, a supported top bend, reopening and an 11.77 mm proof lift. Continue directly into the installed B09 rod motion. For a cutaway, open `?mode=line&relay=1` and play from the lift. Four pairs of fingers grip the sheet before the rod withdraws. The extended slides and revised path reduce the step 7 edge offset from 32.22 to 22.18 mm. The top crease is incomplete. [Preforming and handoff layouts with clamp STLs](public/line/B07.zip) · [Checks](specs/PREFORM.md).

Open `?mode=line&flip=1` for the integrated half turn. Replay from the four-point pickup through the landing on two suction seats. Only the rear grippers withdraw at landing.

Open `?mode=line&back=1` to see the reverse pickup in section. The front seat retracts 10 mm. Two side grips stay locked while the top cup lifts one corner by 8.91 mm. Playback stops with the probe supporting the sheet. Resume to retrace the test lift. The second petal fold remains open. [Rotary bridge, guide STL and axis table](public/line/B10-installed.zip) · [Grip, flex and clearance checks](specs/BRIDGE.md).

Use `?mode=line&station=A&collapse=1` for four-point collapse, rotation and transfer. The arch remains open. Actual holding forces remain unknown. [A04 CAD and test bridge](public/line/A04.zip) · [Checks](specs/COLLAPSE.md).

Use `?mode=line&station=A&fold=1` to watch the shuttle transfer one sheet for two upward and two downward folds before returning it to the original tray. Parallel leaves still have a 3.928 mm gap. [A03 assembly, vacuum plates and travel table](public/line/A03.zip) · [Checks and limitations](specs/FOLDING.md).

Open `?mode=line&station=A` to inspect 56 guide strokes on one flat sheet. Select 鹤喙 to magnify the beak paths. The line bundle includes a stylus assembly, a printable shoe and a full-scale template. [Path derivation and contact assumptions](specs/SCORE.md). Indentation is prescribed. Force and crease retention remain unmeasured.

[CAD bundle](public/line/Line-01.zip) · [Station design](specs/LINE.md) · [Parts](fixtures/parts.csv)

[B09-02 STEP, STL and travel table](public/line/B09-02.zip) · [Handoff checks](specs/HANDOFF.md). The B detail view follows the 72 μm sheet through the lift and transfer to a rounded probe. Sealing, friction and passive folding remain unverified.

[Turnover rig, STLs and loads](public/line/B10.zip) · [Transfer and grip checks](specs/TURNOVER.md). Open `?mode=line&station=B&turn=1` for the continuous lift, four-point transfer and half turn of the same sheet. Flattening and folding the reverse side remain open.

[Reverse pickup CAD and motion](public/line/B10-pick.zip) · [Single-ply and force checks](specs/REVERSE.md). Open `?mode=line&station=B&turn=1&reverse=1` for a 9 mm test lift and probe handoff after landing. The reverse precrease and petal fold remain open.

[C17 STEP, STL and travel table](public/line/C17.zip) · [Neck test stand and sweep checks](specs/C17.md). Station C follows a 72 μm neck coupon through the precrease, opening and reverse fold. The coupon covers 13.82% of the sheet. Springback and full-sheet operation remain unverified.

</details>

## Run locally

Use Node.js 24, npm and a WebGL 2 browser.

```sh
git clone https://github.com/cellinlab/origami-lab.git
cd origami-lab
npm ci
npm run dev
```

Open the printed URL. The finished crane appears first. Select **重新开始** to return to the square. Step with the arrow keys, pause, resume, replay, or drag the timeline to inspect an intermediate pose. Drag to orbit, scroll or pinch to zoom. Reset to restore the guided camera. Append `?step=8.67` to inspect the petal fold or `?step=16.7` to see the beak tuck between the two sides of the raised neck.

## Thickness experiment

Open `?mode=rolling&step=9` or `?mode=rolling&step=17` on localhost or HTTPS. Switch between fixed and moving creases and select 步末截面 to compare two thickness maps. Select a point or inspect the tightest sampled line. The unfolded sheet below highlights overlaps across the whole mesh. The fixed model also includes a local bend radius study.

**Both steps in the moving-crease trajectory retain local solid overlaps.** At a nominal thickness of 0.071 mm the non-incident CCD checks clear 1,204 segments. The adjacent-face sweep clears the region beyond 3 mm from shared features in step 9. Step 17 still violates the gap beyond 5 mm. See the [moving mesh and reproducible counterexamples](specs/ROLLING.md), [fixed baseline](specs/THICKNESS.md) and [test fixture](specs/PROBE.md). No physical test has been performed.

### Steps 9 and 17 · Does the display mesh pass the same checks?

Open `?mode=kami&layers=1` and select 慢放校正. Two pairs of mesh edges crossed in a trial trajectory. After correction they stay more than 1.4 μm apart during the last five intervals. The cross-sectional area of the three gaps fell from 67.53 to 59.01 mm². The sheet is still open.

Use `?mode=warp&space=1&stack=1` to locate the peak stretch and compression in a 15-slice model of the neck. Local strains still reach +19.65% and −31.22% in the refined samples. See the [counterexample, checks and material assumptions](specs/STACK.md) (Chinese).

### Steps 9 and 17 · Can the paper tolerate a tighter fold?

In `?mode=kami&layers=1`, select 慢放同步收拢. The next 28 intervals reduce the air area in the four-ply section from 92.60 to 67.53 mm². The wing tip remains 31.67 mm from its target.

In `?mode=warp&space=1&laminate=1`, compare the two strain peaks. With two sliding interfaces inside the 72 μm sheet, the neck crop passes the layer probes. A finer scan still finds 37.15% extension at precrease and 45.62% compression at tuck. **The sheet remains open and physical feasibility is unresolved.** [Model, checks and reproduction](specs/NEST.md)

### Steps 9 and 17 · Where does the paper still deform?

Open `?mode=kami&layers=1` and compare 调整前 with 看止点. Over 28 more spans after [the previous trial](specs/SQUEEZE.md), the total area between four plies in a 13.36 mm section falls from 108.20 to 92.60 mm². The bottom gap grows. The sheet still falls short of a flat petal fold.

Open `?mode=warp&space=1&relax=1`, select 17 开缝 and play. A new material feed reduces peak beak-root extension from [2.88%](specs/BALANCE.md) to 1.90%. Peak compression there is still 16.88%. A wider scan finds 4.24% extension near the cut edge. **The neck crop remains separate from the whole sheet. Physical feasibility is unresolved.** [Checks and reproduction steps](specs/SETTLE.md)

### Step 9 · Four layers, still far apart

Open `?mode=kami&layers=1` and switch between 三层到位, 切边经过, 四层到位 and 收拢前. The front edge moves from 10.59 to 2.86 mm off axis. The 80 additional whole-sheet intervals clear the continuous collision and trial stretch checks. Four plies keep their order over a 13.36 × 1.40 mm area for the last 30 intervals. **The probe still crosses 12.37 mm of air under the flap. The hub and wing tip end farther from their targets.** [Inspect the gaps and reproduce the checks](specs/REACH.md)

### Does the probe cross the same leaf twice?

Open `?mode=kami&layers=1` and compare 两次穿过前页 with 三层到位. Both cuts have six intersections at 3.17 mm. Only the second cut reaches three distinct regions. The 76 new intervals correct a compression peak between poses and clear the continuous checks at 72 μm. The return is still missing at this probe and the wing tip is 31.25 mm short of its target. [Inspect the material order and reproduce the checks](specs/TURN.md)

### Where is the missing paper in step 9?

Open `?mode=kami&layers=1`, select 再次经过 and advance one frame. The probe 11.47 mm from the centreline meets the rim before it crosses four full layers. Choose 上次止点 at frame 94 to see why only the rear leaf reaches the innermost probe. Those 70 intervals clear the 72 μm constant-thickness checks. The inner turn still stops 6.08 mm short of the axis at this section. [Inspect both crossings and reproduce the checks](specs/INFEED.md)

### A wider crease from the petal fold to the beak

Open `?mode=warp&space=1` to follow three fibres in one 72 μm corner sample. Increasing the pitch to 120 μm and reshaping the reverse arc turns 6.49 μm of local overlap into 3.99 μm of clearance. Two continuous collision checks cleared 288 distinct intervals. **The outer fibre still needs 60% extension, and the two steps have yet to join on one continuous sheet.** [Inspect the comparisons and reproduce the checks](specs/SPACE.md)

### Step 17 · What happens across the paper thickness?

Open `?mode=warp&slip=1&skin=1` to compare the inner skin, middle and outer skin. All three lines start at 131.95 μm. The outer arc already needs 245.04 μm when the neck opens. Changing the shape and slip near the beak reduces the final count of excessive midpoint readings from 12,359 to 389. Two continuous collision checks cleared the neck coupon. **The old creases still exceed the trial strain limit.** [Inspect the cut and reproduce the checks](specs/CARRIER.md)

### Can the plies slide during the reverse fold?

Open `?mode=warp&slip=1` and choose “分层滑动 · 423”. Two marks initially 1 mm apart end up 1.0093 mm apart in space, yet the paper between them measures at least 1.0241 mm. Click the map to compare paths. At the end of the “分层滑动” trial, 12,359 of 209,418 lines still exceed 1.02 mm when measured through their midpoints. Both continuous collision checks cleared the neck coupon. Material strains still exceed the trial limit. [Measurements and reproduction](specs/INTERPLY.md)

### Do the eight layers line up at the neck?

Open `?mode=warp&flow=1&seat=1`. Switch from the original hinge to the strain-limited trial. All 101 fixed probes now cross eight plies, up from 94. The source sectors match at 90 positions on closure and 89 at maximum precrease. Forcing all sectors into alignment stretches part of a 1 mm line by 7.54%. [See the continuous collision checks and material limits](specs/SEAT.md).

### Step 17 · Measure along the paper

Open `?mode=warp&ruler=1&flow=1`. The violet chord connects two marks. The orange line follows 128 segments along the paper. The revised path brings the 5 mm line from 5.7255 mm down to 5.0065 mm. Select “复查 1 mm” to see a separate 1 mm line reach 1.1000 mm. Both continuous collision checks cleared all 60 tuck intervals on the 72 µm neck coupon. The material strain still fails the trial limit. [Measurements and reproduction](specs/REFORM.md)

### Has the front edge reached the centre?

Open `?mode=kami&layers=1` and choose 首次经过. During the first 24 intervals, the ray at 15.10 mm goes from three to four layers. The wing tip is still 31.01 mm from its target at frame 24. Select 继续收边 to revisit that pose.

Open `?mode=warp&ruler=1` to check a separate neck sample at step 17. Two points initially 5 mm apart end up 5.349 mm apart. Holding these endpoints would violate the trial stretch limit of 2%. [Layer order, witnesses and reproduction](specs/CLOSURE.md)

### From petal fold to beak tuck on a single corner

Open `?mode=warp&frame=96`. Switch between 9 提角, 16 合颈 and 17 内翻. Pause to locate the largest sampled stretch deviation across seven bends. At closure and tuck, select 剖面 for a cut through the mesh.

Two continuous checks detected no self-intersection along the 468 segments of this 72 μm crop. In the default trial, 81 of 101 probes found the intended sector order before the tuck and 121 of 121 matched in a small window after it. **Material deformation is still excessive. Full-sheet feasibility remains open.** [Section mechanics and reproducible checks](specs/WARP.md)

### Where did the eight layers go?

Open `?mode=guide` and choose 沿中缝. Compare 52 mm, 八层窗口 and 折喙线. The same 72 μm corner passes 488 continuous collision checks from flat to a trial neck closure. A line at 52 mm crosses eight layers but repeats source sectors. The window at 57.07 mm has the intended order. **The beak crease is still missing layers, so step 17 cannot follow this motion.** [Layer tracking, slip and reproduction](specs/GUIDE.md)

Use `?mode=register` to trace the beak line to all eight sectors. The tutorial marks are too close even for oblique folds under the trial strain limit. Staggering them clears that test, but a single straight bend cannot align both ends. [Spacing and fold axes](specs/REGISTRATION.md)

### Can the neck be narrowed after the petal fold?

Open `?mode=roll` and switch between 9 提角, 10 背面 and 沿折线. On this 72 μm corner, the return leaves a local 12 μm gap. At 40 mm along the original edge, the front offset falls from 6.25 to 4.04 mm. Two white dots track the same material as the earlier beak test. **The next concentric two-ply turn still lacks room on the original axis.** Use the width slider to inspect the overlap. [Cross sections, layer order and loads](specs/RETURN.md)

### Does one extra micrometre matter?

Open `?mode=kami` and scrub interval 221. Using a [published thickness of 72 μm](specs/KAMI.md), compression at the purple mark reaches 2.0122% on the old path and falls to 1.9721% after correction. All 510 intervals clear the constant-thickness checks. The petal fold still falls short of alignment. Open `?mode=kami&step=17` to inspect the separate neck crop. Its final stack is in order, but the old crease exceeds the strain limit.

### Lift the front layer of an intact sheet

Open `?mode=petal`. Select 定位纸背 to locate the near-contact and 播放剖面 to play the cross-section. 看补折 replays the neck bend. Corrections address a penetrating proposal, excessive compression between knots and a coarse mesh intersection. The new path clears all 479 constant-thickness intervals. The edge midpoint still misses the centerline by 23.62 mm. **The whole sheet has yet to reach step 17.** See the [contact, layer order and reproduction notes](specs/RELIEVE.md).

Open `?mode=petal&gather=1` for the [whole-sheet trial](specs/PETAL.md). Select 侧看 (side view), 收边前 (before gathering), 折中位置 (smallest worst error) or 只看收边 (replay the last 98 intervals). The tip error drops from 43.86 to 22.00 mm while the center error rises from 19.17 to 43.76 mm. Select 收边压缩点 to see the repair at frame 414. All 465 intervals pass the constant-thickness stretch and collision checks. **The petal is still open and has not been validated with real paper.**

### Follow the same corner from flat stock to the beak precrease

Open `?mode=sequence&step=9` during the lift or `?mode=sequence&cut=1` for the eight-ply cross-section. Compare frames 72–73 and 324–325 at the 2% screening threshold. The revised winding and mesh follow the tutorial direction and pass continuous collision checks across 252 distinct intervals on this crop. **The material screen fails.** Compression at the inner probe reaches 94.87% during forced tightening. The control sequence stops after opening the precrease. See the [motion, rejected mesh and reproduction steps](specs/SEQUENCE.md).

### Leave room for the petal fold

Open `?mode=spine&wide=1` at the end of step 9. Switch between 先留宽度 (wide) and 原来窄折 (narrow). The wider fold reduces surface strain at the two markers from 84.52% to 1.77% but leaves a 6.25 mm gap in the projected edge alignment. Select 侧看 (side view), then 10 背面 (back) to see three layers become four in the yellow window. Both continuous collision checks pass for 264 distinct intervals on this crop. **Tightening exceeds the material limit again.** The first readings over 2% occur at frame 170 on the spine and frame 175 at the markers. Step 17 still fails. See the [bend widths, layer order and alignment bounds](specs/LOOSE.md).

### Inspect the inside reverse

Open `?mode=spine` to follow two marked spots from the beak back to the petal fold. Select 72 and 73 to inspect the lift. Moving the bend along the spine keeps two central strips within the 2% trial limit across their full thickness. After correcting a vertex piercing a face, the refined shell clears both collision checks over 60 intervals. **The crop still fails the material screen.** An earlier crease exceeds the limit during the precrease in step 7 and again in step 9. See the [mark history, counterexample and reproduction steps](specs/SPINE.md).

Open `?mode=tuck`. Select 开中缝 to open the spine, press play and select 层序 to inspect the final stack. This branch releases the broad precrease without tightening it. The refined shell clears 60 additional continuous collision intervals. All 121 sampled lines find eight beak plies between two groups of four neck plies. Sliding the material reduces compression at one mid-surface probe from 60.64% to 21.28%. **The material screen still fails.** With fixed endpoints in the current neck patch, a 4.4 mm line must span at least 5.118 mm. This remains a local simulation without a physical test. See the [inside reverse, layer tracing and length bound](specs/TUCK.md).

### Test the petal and the beak in cross-section

Open `?mode=feed` for the [step 17 slip comparison](specs/FEED.md). Choose 层序 to inspect the eight layers and 放大标记 to follow a material point. Allowing tangential motion reduces the peak mid-surface strain from 5.03% to at most 2% on this crop. The registered region keeps its sector order. Continuous collision checks clear 60 intervals. **The precrease stays open** with an 11.75 mm difference in spine heights. The tightest pre-existing return requires 84.52% outer strain at constant thickness.

Open `?mode=wrap&step=17&cut=1` to trace [one sheet through seven rounded returns](specs/WRAP.md). Drag the slider for the 3D precrease. Three settings achieve the 180° turn with excessive stretch. The wider bend turns the spine by only 14.43°. Switch to `?mode=wrap&step=9` for both halves of the lifted front panel. All five local trials pass collision checks over 300 intervals. The surrounding sheet is absent.

Open `?mode=corner&step=9` or `?mode=corner&step=17` to [track two corners from the step 6 surface](specs/CORNER.md). Both crops pass local strain and collision checks across 771 synchronized intervals. The beak precrease falls short and none of the 441 probe rays near the tip capture all eight sectors. The paper between the two crops is absent.

Open `?mode=round&step=17&joint=1&packet=1` and change the angle, position or paper thickness. With 0.071 mm stock and a 2% strain limit, even freely sliding plies lack room for eight concentric half-circles on any single transverse cut. Switch to `step=9` to compare the lifted front ply. The [continuous separation argument](specs/PACKET.md) applies only to free strips. Their edges have yet to be joined to the full sheet.

### From a flat sheet

Open `?mode=prefold&step=1` for the [four pre-folds](specs/PREFOLD.md). Try different paper thicknesses and inspect the cross-section at first collapse. A 2 mm bend radius leaves a 3.929 mm gap at 180°. Permanent creasing remains unmodeled.

Open `?mode=prefold&step=6` to compare cross-sections and map the deviation from the tutorial. **Continuous geometric checks reach 95.37% of the step 6 timeline.** The two pairs of corners are still 17.71 and 7.61 mm apart. The bowed sheet spans about 46 mm in the closing direction. Select 放大止点间隙 to inspect a gap of about 0.07256 mm between regions at least 5 mm apart on the original paper. See the [continuous surface, collision checks and mesh errors](specs/SQUARE.md).

Open `?mode=prefold&step=6&press=1&guide=1` to [guide the inner folds](specs/PRESS.md). The central window 5 mm off the centreline now changes from two to four plies. The sheet remains about 38.31 mm high. Compare the other path, which lowers the arch to about 38 mm but leaves two plies in that window. Both motions passed collision checks. Neither completes the square base.

Open `?mode=prefold&step=6&press=1&guide=1&arch=1&end=1` to [measure the arch](specs/PRESS.md#压低时纸拱会回升吗). Compare 压低前 and 压低后. The arch rose slightly during corner alignment. Its height decreases continuously over the last 18 intervals.

Open `?mode=prefold&step=6&press=1&guide=1&corners=1&end=1` for a [close-up of the four corners](specs/PRESS.md#复查收角). Select 收角前 and 收角后 to compare all six corner pairs. The largest distance falls from 5.46 mm to 3.12 mm, then to 2.80 mm as the arch lowers. Select 复查收角干涉处 to inspect the two spots that overlapped in a rejected trial.

Track the same four material points into the independent trials for steps 9 and 17. The [local rigid patch](specs/FIBERS.md) preserves thickness and lengths. It is a local target.

Open `?mode=round&step=9&joint=1` or `?mode=round&step=17&joint=1` for the [paired-surface corrections](specs/DIRECTORS.md). Scrub the timeline to compare distances at a fixed material point. Select a point on the unfolded map to locate a conflicting bend in 3D. Append `&original=1` for the [previous fit](specs/JOIN.md). Two collision checks found no boundary crossings over 246 intervals. No distinct crease regions appeared out of order along 441 probes per step. At the end of step 9 all probes matched the six-layer reference. In step 17, 108 probes still cross the same region more than once. Select 定位重复片区 to inspect one case. **Material deformation still exceeds the limits.** The largest distances between paired surface points are 0.1960 and 0.1728 mm.

### Local bends in a full sheet

Open `?mode=round&step=9` or `?mode=round&step=17`. Use 定位最急折痕 for the critical crease or 逐段对比 for the continuous angle bounds. The peak bound fell from 139.6° to 130.3° in step 9 and from 120.8° to 117.0° in step 17. Two boundary checks found no penetration across 246 intervals. **Excessive local thickening and stretch still prevent physical acceptance.** See the [sharp fold checks](specs/FAN.md).

Select 定位最短时刻 to follow the same pair of points on opposite sides of the paper. Even their minimum distances reach about 1.71 and 2.29 times the reference thickness, respectively. See the [thickness checks and rejected correction](specs/FIBERS.md).

Use the three buttons under 两帧之间的纸层 to compare solid segments at and between keyframes. The count changes from 5 to 6 and back in step 9, and from 9 to 8 and back in step 17. A material map locates the tightest fold and largest internal stretch separately. See the [layer order checks](specs/ORDER.md).

Select 回放最后 48 段 in step 17 for a close-up of the beak. The tip approaches without reversing over those intervals and stops 1.91 mm from the target. Its projected angle reaches 40.6°, about 24° short of the tutorial. See the [beak correction](specs/BEAK.md) and [mesh refinement](specs/ROUND.md).

### Closed solid sections

Inspect `?mode=body&step=9` or `?mode=body&step=17`. Select **剖开测线** to cut through the six or eight layers. This separate experiment covers one short motion near the end of each step, with fixed material coordinates. Continuous checks detected no boundary crossings or inverted tetrahedra in these two segments. Excessive shear and stretch remain inside the solid. Neither full step has been validated for physical paper. Run `npm run physics:body` to check the data or see the [method and results](specs/BODY.md).

### Longer solid trajectories

Open `?mode=path&step=9` or `?mode=path&step=17` to step through the petal fold and the inside reverse fold. Compare a fixed section with one that follows a mark on the beak. The panel also includes an isolated strip with a finite bend radius.

Two independent checks detected no boundary crossings over 246 intervals in these two separate trials. **Both trials exceed the deformation screen.** The final projected angle between the beak and the neck reaches 39.2° against the tutorial target of 64.6°. Neither physical feasibility nor continuity with the rest of the crane has been established. Run `npm run physics:path` to check the browser assets. See the [method and limitations](specs/PATH.md).

## Verify and extend

```sh
npm test
npm run build
npm run preview
npm run --silent pose -- 8.7 > pose.json
```

Each zero-based index in `triangles` refers to the same point in `materialXY` and `positions`, in mm. The signed `layerRanks` follow the material normals in triangle order. The static build goes to `dist/`. No site has been deployed.

React controls an 18-step lesson. Three.js renders a single 150 mm square constrained by rigid faces and shared creases. The tests sample 3,502 poses for edge lengths, area, seam closure and transverse triangle crossings. At 348 poses they also check overlap order, contact direction and interleaving along seams. The zero-thickness model allows stacked faces. It does not certify continuous collision avoidance, global layer order, forces, material response or physical feasibility.

See the [derivation and test scope](specs/KINEMATICS.md), [tutorial sources](specs/SOURCES.md) and [project goals](specs/VISION.md) in Chinese. To contribute a new model, implement [Lesson](src/lesson.ts) alongside the [crane](src/models/crane/index.ts) with sources, constraints, tests and known failure cases.

## 造物矩阵

[加入造物矩阵](https://zaowujuzhen.com/about)，分享你的折纸模型、实折记录和机构试验。

[使用 `GITHUB` 领取月度会员](https://zaowujuzhen.com/prime?plan=monthly&discount=GITHUB)，每个账号限一次，长期有效。礼物由项目作者提供，与 GitHub 平台无关联。
<!-- bip:project:end -->

<!-- bip:creator:start -->
## 关于作者

你好，我是 **Cell 细胞**。我写代码，也写文章，把好奇心做成作品，探索更自主的工作与生活。

- [个人站 · cellinlab.com](https://cellinlab.com/)：作品、文章与联系入口。
- [造物矩阵](https://zaowujuzhen.com/about)：连接正在创造的人、作品与实践；公开创作记录、会员内容与交流是其中的一部分。
- [X · @cellinlab](https://x.com/cellinlab)：公开探索和开发进展。

扫码加我微信，备注 **GitHub** 就行。点击图片可查看原图。

<table>
  <tr>
    <td align="center" width="33%"><a href="public/wetouch/wechat.webp"><img src="public/wetouch/wechat.webp" alt="Cell 细胞个人微信二维码" width="180"></a><br>个人微信</td>
    <td align="center" width="33%"><a href="public/wetouch/wechat-channels.webp"><img src="public/wetouch/wechat-channels.webp" alt="Cell 细胞视频号二维码" width="180"></a><br>视频号</td>
    <td align="center" width="33%"><a href="public/wetouch/wechat-official.webp"><img src="public/wetouch/wechat-official.webp" alt="Cell 细胞呀微信公众号二维码" width="180"></a><br>公众号 · Cell 细胞呀</td>
  </tr>
</table>

## 赞助

如果这些项目对你有帮助，也欢迎支持我的持续探索。

<table>
  <tr>
    <td align="center" width="50%"><img src="public/sponsor/zfb.webp" alt="支付宝赞助二维码" width="180"><br>支付宝</td>
    <td align="center" width="50%"><img src="public/sponsor/wx.webp" alt="微信赞赏二维码" width="180"><br>微信赞赏</td>
  </tr>
</table>
<!-- bip:creator:end -->

## License

[MIT](LICENSE). Contact and sponsorship are optional.
