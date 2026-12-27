# 传统千纸鹤的 18 步核对

2026-12-26 对照下列手折教程。编号以本项目为准，时间轴的整数表示完成该步。每条路线的起始方向、翻面次数和分步方式有所不同。

- [Origami.me · Peter Saydak](https://origami.me/crane/) 用两组相反方向的预折收成双正方形。采用其前 14 步的路线。后半段该教程用翻页、上折和摆动整理颈尾。
- [Brother 与 Origami.me 的 52 步图解](https://global.brother/-/media/global/origami/pdf/howto-crane-en.ashx)用压扁折得到同一个基底。重点核对第 2 页的花瓣折，以及第 4、5 页先立颈后折头的次序。
- [NIPPONIA 第 41 期，ORIGAMI HOUSE 图解](https://web-japan.org/nipponia/nipponia41/en/feature/feature04.html)第 7–9 步给出还原方形、提上层、两侧内收和背面重复。第 13–17 步把颈尾、头和展翼分开。
- [Tuttle 折鹤图解](https://www.tuttlepublishing.com/content/docs/OrigamiContest/Origami_Folding_Instructions_Crane_MEDIUM.pdf)和 [LaGuardia Japan Club 图解第 2 页](https://t-nagano.com/projects/JapanClub/docs/origamiCrane2012Poster.pdf)用于交叉核对颈尾内翻。这里直接开层内翻，省去 Brother 32–40 的反复辅助预折。

| 步 | 对照位置 | 仿真里应看到什么 |
| --- | --- | --- |
| 1 | Origami.me 1 | 150 mm 方纸，一角向下 |
| 2 | Origami.me 1 | 上下角重合，展开 |
| 3 | Origami.me 1 | 左右角重合，展开 |
| 4 | Origami.me 2–3 | 翻面，第一组对边相合再分开 |
| 5 | Origami.me 3 | 第二组对边相合再分开，翻回正面 |
| 6 | Origami.me 4 | 两侧角收入内部，四个角都在开口端 |
| 7 | Origami.me 5 | 正面左右下斜边同时贴向中线，背面保留原宽 |
| 8 | Origami.me 6 | 顶部小三角连同所含纸层一起下压、展开 |
| 9 | Origami.me 7–8、Brother 14–17 | 先恢复方形。只提正面最上层底角，另外三个角不动，两侧向内收 |
| 10 | Origami.me 9–11、Brother 18–26 | 翻面，预折并展开，沿已有横痕提起另一层。正面已折出的翼尖不动 |
| 11 | Brother 27–28 | 正面两条下斜边同时折向中线 |
| 12 | Brother 29–31 | 背面重复，保留独立的两根细角 |
| 13 | Brother 41 | 只分开右半边前后两页，尖角仍向下 |
| 14 | Brother 42 | 右尖角向上内翻，夹在两页之间，形成尾巴 |
| 15 | Brother 43 | 打开左半边，保留已折好的尾巴 |
| 16 | Brother 44 | 立起左尖角，合拢后颈尖仍然笔直 |
| 17 | Brother 45–50、NIPPONIA 16 | 颈尖先向外预折一次，展开，撑开两层再把喙压进去。颈根不动 |
| 18 | Brother 51–52、NIPPONIA 17 | 同时拉开两翼。保留角状的背部，省略手工按圆的整形动作 |

第 9 步用对称运动同时收两边，手折时可以分先后。第 17 步采用一次预折，没有把首尾轮廓相同的预折和内翻合成一次动作。几何约束、临时弯折线、角度和节拍是本项目的建模选择，详见[运动学与验证范围](KINEMATICS.md)。教程只支持手法和动作顺序。

[Origami Simulator](https://origamisimulator.org/) 展示多条折痕同时施力的数值方法。本项目自行推导分段运动学，未复制参考站点的源码、图示或模型。[BIP 模板](https://github.com/cellinlab/vibecoding-bip-template/tree/391b89ae9b6a18cb7cace852e61afd4304fc534f)保留 MIT 原声明、作者区与原始图片。React、Three.js、Vite 使用 MIT，Lucide 图标保留其包内许可。

2026-12-27 的[颈侧内翻实验](TUCK.md)采用相同的先后次序。为了检查同一纸角的厚度和层序，截去纸尖和身体，展开预折后把整个局部中缝打开。观察到的 4、8、4 分组来自三维截线。手折图解没有给出这样的测量，也没有保证这条轨迹的材料可行性。
