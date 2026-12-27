# 第 9 步 · 四层保持顺序后继续收拢

打开 `?mode=kami&layers=1`，选 3.17 mm，点「收拢前」「慢放收拢」和「看止点」。紫线沿截面的深度方向。表中量的是该直线上相邻两层之间的空气长度。**四层都到位了，纸仍未压平。**

[Brother 纸鹤图解第 2 页](https://global.brother/-/media/global/origami/pdf/howto-crane-en.ashx)和 [NIPPONIA](https://web-japan.org/nipponia/nipponia41/en/feature/feature04.html)给出提角、收进两侧和压平的先后关系。一个观察窗口有四层不能替代压平这一步。纸厚沿用[一种 Kami 的测量值](https://www.origamiusa.org/thefold/article/paper-review-12-kami)，尚未测量待用批次。

## 结果

从[上一段](REACH.md)整纸节点 760 接到节点 817，网页收边帧 250 到 307。原纸 150 × 150 mm，厚 0.072 mm。每格按折边至前页、前页至内页、内页至底页的次序列出三个间隙，单位 mm。

|离中线|收拢前|止点|
|---:|---|---|
|3.17|12.367 / 2.862 / 0.411|5.936 / 3.130 / 0.130|
|11.47|5.926 / 7.412 / 0.091|3.900 / 3.290 / 0.313|
|15.10|4.224 / 7.137 / 0.070|4.305 / 2.649 / 0.085|
|16.53|2.365 / 7.875 / 0.072|2.230 / 3.867 / 0.061|

- 纸边正面离中线 2.860 → 2.397 mm，内页回弯 2.744 → 2.456 mm。自由边会比回弯更靠近中线。现在按原纸上的折痕排除自由边，避免追错点。
- 侧边中点到教程目标的三维距离 30.200 → 27.811 mm，纸心 31.976 → 32.899 mm，翼尖 31.451 → 32.056 mm。两处标记角度从约 150°、141° 变为 169°、166°。未让下一步从这个状态继续。
- [引导程序](../physics/petal/squeeze.py)先用 20 次移动带动折边、前页和底页，再用 3 次移动减小自由边速度，最后 25 次把目标增量缩到该组的 67%。9 个过渡另求校正姿态。48 次推进共 57 段。每段复核经过的状态，舍弃只在两端满足约束的路径。

## 检查范围

- [连续厚纸体](../physics/petal/closure.ts)以中面控制点分段线性移动、即时法线各偏置 36 μm，主伸长比范围保持在 0.98 到 1.02 内。分离检查处理 4,197,208 个候选对，细分深度最高 21。节点全厚度的 Green 应变均方根从 1.792% 增到 1.844%。±2% 是几何筛查假设。无严格向外舍入证明，未标定纸张的弹塑性。
- [显示闭壳](../physics/petal/closure_check.py)有 101,250 个顶点和 202,496 个三角形。双精度和取整到 Float32 的两条顶点路径均检查有向邻接、静态相交和 IPC Additive CCD，阈值 0.00002 mm。两条路径的 57 段均未检出碰撞。旧接触窗口各检查 37,175 个面与时间段组合。
- [按交点读原纸分区](../physics/petal/turn_order.py)，四条线在整个新增区间均为折边、前页、内页、底页。两种精度各查 [22,132 个截面三角形与区间组合](../physics/petal/turn_strip.py)。纸边两个表面在截面上始终处于中线和 3.17 mm 测线之间。
- [光滑纸面](../physics/petal/reach_patch.py)在 x 为 −16.53 到 −3.17、y 为 −10.85 到 −9.45 mm 的矩形保持四层次序。新增区间分出 2,154 个通过分类的片与时间窗组合，最深 6 层，终点 110 条边计算出四区绕数 +1、−1、+1、−1。与上一段末尾合计 87 段。没有将局部层序外推到整张纸。
- [第 17 步](BALANCE.md)的颈部仍为独立裁片。两个入口都在展示给定位移下的纸张，未计算真实接触力或验证实纸成形。

按 [REACH](REACH.md) 的环境和先后顺序生成前序网格。重新求解会写出本地副本并要求与网页文件一致。

```sh
export OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1
python physics/petal/squeeze.py
npm run physics:squeeze
python physics/petal/closure_check.py --squeeze
python physics/petal/turn_order.py --squeeze
python physics/petal/turn_strip.py --squeeze
python physics/petal/reach_patch.py --squeeze
node --test tests/closure.test.ts
```
