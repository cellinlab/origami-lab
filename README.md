<!-- bip:project:start -->
# Origami Lab · 折纸实验室

[English](README.en.md)

一张方纸，四个角。折完千纸鹤，哪两个角变成了翅膀？打开三维教程，拖动进度条，跟着任意一个纸角走完全程。

这是一个折纸仿真实验室。第一件作品是传统千纸鹤。以后会探索用 3D 打印的机构自动折纸，当前可对照理想手折教程与纸厚实验。

## 在本地打开

使用 Node.js 24、npm 和支持 WebGL 2 的浏览器。

```sh
git clone https://github.com/cellinlab/origami-lab.git
cd origami-lab
npm ci
npm run dev
```

打开终端显示的地址。初始画面是完成的纸鹤，点「重新开始」回到方纸。

- **跟着折**　用上一步、下一步或左右方向键逐步操作。可暂停、继续、重播当前动作。
- **看纸层**　拖动旋转，滚轮或双指缩放。重置视角可恢复跟随教程的镜头。点「折叠步骤」跳到任意一折，拖动进度条停在两步之间。
- **第 9 步**　从第 8 步点下一步，或在地址末尾加 `?step=8.67`。转到侧面看最上层的下角抬起，另外三个纸角留在原处。
- **第 17 步**　从第 16 步点下一步，或用 `?step=16.7` 查看颈尖特写。先斜折再展开，随后打开颈尖，把喙压进两层之间。

## 纸厚实验

点「纸厚实验」或加上 `?mode=rolling&step=9`、`?mode=rolling&step=17`。可切换固定折痕与允许移动两种模型，用「步末截面」对照加厚前后的距离，点图选择测量线或定位最紧处。下方的原纸图标出测量区外的重叠。固定折痕版另可调节局部弯曲半径。

**移动折痕轨迹的两步都有局部实体重叠，尚不能交给机器执行。** 在 0.071 mm 标称厚度下，1,204 个连续区间通过了非邻接碰撞复查。另查共用顶点和折边的纸面后，第 9 步在距共用特征 3 mm 以外通过，第 17 步在 5 mm 以外仍有干涉。详见[移动折痕、反例和复算方法](specs/ROLLING.md)、[固定折痕基线](specs/THICKNESS.md)和[试纸夹具与流水线构想](specs/PROBE.md)。未打印、未实折。

### 第 9 步，整张纸一起动
用 `?mode=petal` 看[带厚度的整纸试折](specs/PETAL.md)。点「侧看」「只看提角」，再切换「稳住颈尾」与「放松颈尾」。两条路径各 367 段，均通过连续曲面和封闭网格碰撞检查。约束版把下层三个角的最大偏移从 18.51 mm 降到 3.79 mm，但翼尖距目标仍有 43.86 mm。**花瓣折尚未合拢，实纸未验证。**

### 第 9、17 步的局部试折

打开 `?mode=feed`，点「层序」和「放大标记」，比较[第 17 步锁住与放开纸层](specs/FEED.md)。沿纸面错动后，局部中面最大伸缩幅度从 5.03% 降至 2% 以内，指定重叠区保住了八层原纸的顺序。60 段连续碰撞检查未发现相交。**预折仍未压平**，中缝两端高差 11.75 mm。最窄旧折边在恒厚模型下外侧伸长 84.52%，未通过材料检查。

打开 `?mode=wrap&step=17&cut=1` 看[带七条折边的八层直颈](specs/WRAP.md)。从一个纸边沿编号走到另一个，拖动滑块回到三维。比较四种预折方案。斜折能转满 180° 的三种方案均有过度伸长，分散弯折后中缝只偏转 14.43°。`?mode=wrap&step=9` 可查看横痕左右相连的整块前页。五条局部路径共 300 段通过连续碰撞检查，均未接回整张纸。

在 `?mode=corner&step=9` 或 `?mode=corner&step=17` [跟踪翼尖和颈尖](specs/CORNER.md)。两块纸角从第 6 步整纸曲面出发，771 段运动通过局部厚度与连续碰撞检查。打开教程虚线，能看到第 17 步预折仍未到位。喙尖附近 441 条测线都未覆盖预期的八层。两块纸角之间的材料尚未接回。

在 `?mode=round&step=17&joint=1&packet=1` 改变角度、沿折线取样或试换纸厚。第 17 步预折八层，按 0.071 mm 纸厚和 2% 伸缩限制，即使允许自由滑动，最长截线也放不下八层同心半圆。改成 `step=9` 比较抬起的一层。[可用纸宽与连续分离](specs/PACKET.md)仅针对放开折边的局部纸带，整纸尚未接通。

### 从平纸开始

打开 `?mode=prefold&step=1` 查看[四次预折](specs/PREFOLD.md)，可改纸厚、侧看折线、试压到首次塌缩。默认 2 mm 半径下，弯回 180° 后仍有 3.929 mm 的间隙。尚未模拟永久压痕。

打开 `?mode=prefold&step=6` 对照厚纸和教程截线，查看全纸位置偏差。**第 6 步连续几何检查到教程时间轴的 95.37%。** 左右角相距 17.71 mm，上下角相距 7.61 mm。中部仍然拱起，整纸高度约 46 mm，尚未收成双正方形。点「放大止点间隙」查看最靠近的两处纸面。原纸上相距至少 5 mm 的区域，模型最窄间隙约 0.07256 mm。见[连续曲面、碰撞检查与网格误差](specs/SQUARE.md)。

用 `?mode=prefold&step=6&press=1&guide=1` [引导内层](specs/PRESS.md)，点「内层到达前」和「查看四层」。距中线 5 mm 处从两层变成四层，压合后整纸仍高约 38.31 mm。点「对照只压低拱顶」看另一种动作，整纸能压到约 38 mm，这里却始终只有两层。两条路径都未检出穿透，也都未压平。

用 `?mode=prefold&step=6&press=1&guide=1&arch=1&end=1` [侧看整纸高度](specs/PRESS.md#压低时纸拱会回升吗)。点「压低前」「压低后」查看最后 18 段。收角时纸拱曾升高，这 18 段每两帧之间都在下降。

用 `?mode=prefold&step=6&press=1&guide=1&corners=1&end=1` [放大四个纸角](specs/PRESS.md#复查收角)。点「收角前」和「收角后」，旋转查看最远两角间距从 5.46 mm 缩至 3.12 mm，压低后缩至 2.80 mm。点「复查收角干涉处」，查看快速收角时发生重叠的两处纸面在修正路径上的间距。

点「追踪第 9 步」或「追踪第 17 步」对照同一块纸。进入独立轨迹，展开「把这四个点放回同一平面」看[局部修正](specs/FIBERS.md)。平片单独计算。

**核对第 9、17 步的纸厚**　用 `?mode=round&step=9&joint=1` 或 `?mode=round&step=17&joint=1`，点「定位对照点」并拖动进度条，展开「哪些折角限制了纸厚？」可在原纸上选点查看三维位置。两步的 246 个运动区间经两套碰撞算法复查，未检出外壳穿透。按原纸片区比较，每步 441 条测线未见不同片区倒序。第 9 步末均与六层参考吻合。第 17 步末有 108 条线重复经过同一片区，点「定位重复片区」看截面。**材料仍超限**，两步正反面对应点最大距离分别为 0.1960 和 0.1728 mm。见[纸厚修正与冲突位置](specs/DIRECTORS.md)和[上版整纸](specs/JOIN.md)。

### 细分弯曲区域

用 `?mode=round&step=9` 或 `?mode=round&step=17` 查看厚纸实体。「定位最急折痕」会放大局部，点「逐段对比」查看帧间转角上界。第 9 步全程上界从 139.6° 降到 130.3°，第 17 步从 120.8° 降到 117.0°。两步的 246 个运动区间未检出外壳穿透。**局部厚度和伸缩仍然超限，尚未通过实纸验收。** [急折、连续检测与复算](specs/FAN.md)。

点「定位最短时刻」跟随纸张两面的同一对材料点。两步在点距最小时也分别达到原纸厚的约 1.71 和 2.29 倍。见[厚度检测与缩短试验](specs/FIBERS.md)。

点「两帧之间的纸层」下方三个位置，检查第 9 步的 5 → 6 → 5 段和第 17 步的 9 → 8 → 9 段。另可在原纸上分开定位最急折边和最大伸长单元。见[连续层序与截面差异](specs/ORDER.md)。

第 17 步点「回放最后 48 段」看喙尖特写。末段不再回摆，终点偏差 1.91 mm，喙颈投影夹角 40.6°，比教程小约 24°。见[喙尖修正](specs/BEAK.md)、[弯曲带与内部变形检查](specs/ROUND.md)。

### 连续厚纸轨迹

打开 `?mode=path&step=9` 或 `?mode=path&step=17`，逐帧查看花瓣折和内翻鹤喙。切换固定与跟随测线，比较喙尖移出测区之前和之后的纸层。展开「把尖折线改成圆弧会怎样？」可单独试折一条等厚纸带。

这两段独立轨迹共 246 个连续区间，两套算法均未检出边界穿透。**第 17 步的喙与颈只转开 39.2°，教程目标是 64.6°。两段都有过大的局部变形，实物可折性未通过验收。** 见[轨迹、折角与材料限制](specs/PATH.md)。运行 `npm run physics:path` 可核对网页文件。

### 厚纸实体和截面

用 `?mode=body&step=9` 和 `?mode=body&step=17` 打开[闭合实体实验](specs/BODY.md)。点击「剖开测线」后可以转动剖面。红色测线在两步分别穿过 6 层和 8 层。试动时原纸坐标固定，测量范围覆盖纸边和折线交汇处。两个短时段都没有查到外壳穿透或单元翻转。内部仍有过大的剪切与伸缩，不能证明整步可折。运行 `npm run physics:body` 可复查实验数据，严格验收仍未通过。

## 验证与复用

```sh
npm test
npm run build
npm run preview
npm run --silent pose -- 8.7 > pose.json
```

最后一条命令把第 8 步和第 9 步之间的一个姿态导出为 JSON。原纸坐标 `materialXY` 和三维毫米坐标 `positions` 使用同一组索引，`triangles` 从零开始编号，`layerRanks` 给出每个面的相对层序。构建产物在 `dist/`，未部署站点。

React 负责交互，Three.js 显示同一张 150 mm 方纸的 18 个步骤。刚性三角面由折痕和共享边约束。3,502 个姿态通过边长、面积、接缝及非共面横穿检查。另在 348 个姿态检查贴合顺序、折边交错和接触方向。采用零厚度纸面，采样无法排除帧间干涉，尚未验证真实纸厚、受力与实物可折性。

详见[几何推导与测试边界](specs/KINEMATICS.md)、[折法来源](specs/SOURCES.md)和[项目目标](specs/VISION.md)。欢迎按 [Lesson 接口](src/lesson.ts)增加独立折法，参考[千纸鹤模型](src/models/crane/index.ts)。提交时请附折法来源、约束、测试和已知失效情形。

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

[MIT](LICENSE)。作者介绍、联系与赞助均不构成额外授权条件。
