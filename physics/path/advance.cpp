#include "body/solve.h"
#include <chrono>
int main(int argc, char **argv) {
  // input grid, binary targets, output prefix, iterations, profile, tracking,
  // tether, damping, prediction. Each invocation resets the predictor.
  if (argc != 10 && argc != 11)
    return 1;
  auto t0 = std::chrono::steady_clock::now();
  Grid g(argv[1]);
  body::Sheet prior(argv[1]);
  // Only the two pinned B meshes have these guide indices and refinement.
  if (g.n != 4765 && g.n != 5403)
    throw std::runtime_error("Unknown specimen");
  const bool petal = g.n == 4765;
  Fit f(g);
  std::ifstream drive(argv[2], std::ios::binary);
  drive.exceptions(std::ios::badbit);
  auto x = prior.x;
  x.insert(x.end(), prior.rest.begin(), prior.rest.end());
  x.insert(x.end(), prior.d.begin(), prior.d.end());
  f.sliding = true;
  f.solid = true;
  f.project = true;
  f.local = true;
  f.jacobian = .24;
  f.gaugeGoal = 1.05;
  f.lengthWeight = .00025;
  f.upperWeight = .00015;
  f.volumeWeight = .0001;
  f.lengthSpring = .000005;
  f.catchGap = .077;
  f.lim = 1.2;
  f.cap = .0001;
  f.bend = .000001;
  f.fan = 0;
  f.reach = petal ? 1.7 : 2.;
  f.bulk = .0006;
  f.lower = .4;
  f.upper = f.reach;
  f.shear = .000045;
  f.contact = 24;
  f.power = 500000;
  f.target = 1.032;
  f.stiff = .47;
  f.flex = .012;
  f.limit = .43;
  const std::string profile = argv[5];
  auto &driveParams = f.drive;
  driveParams.control = std::stod(argv[6]);
  driveParams.tether = std::stod(argv[7]);
  driveParams.damp = std::stod(argv[8]);
  double pred = std::stod(argv[9]);
  driveParams.reg = .000002;
  driveParams.adaptive = profile != "lift";
  driveParams.maxStep = driveParams.adaptive ? 6. : 2.;
  driveParams.gain = driveParams.adaptive ? 4. : 1.;
  driveParams.tip = petal ? 64 : 30;
  if (profile == "bend" || profile == "fold") {
    f.cap = .006;
    f.lim = 1.48;
    f.power = 1450000;
    f.flex = .045;
    f.limit = .44;
    if (profile == "fold") {
      f.stiff = 3.5;
      f.target = 1.045;
      f.power = 4900000;
      f.volumeWeight = .000014;
      f.upperWeight = .00002;
      f.lengthWeight = .000035;
    }
  } else if (profile == "tip") {
    driveParams.gain = 22.;
    f.power = 2500000;
    f.stiff = .8;
    f.target = 1.04;
    f.limit = .48;
  } else if (profile != "lift" && profile != "turn")
    return 2;
  // Separate diagnostic. Pull all four corners with equal weights while
  // holding the active tip near its starting position.
  if (argc == 11) {
    if (profile != "lift")
      return 2;
    driveParams.corners = true;
    driveParams.gain = std::stod(argv[10]);
    f.stiff = 1.5;
    f.power = 4000000;
    f.target = 1.036;
    f.upperWeight = .000045;
    f.lengthWeight = .000075;
    f.volumeWeight = .00003;
  }
  if (!drive.is_open() || driveParams.control <= 0 || pred < 0)
    return 2;
  Pose prev;
  Pose next(176), target;
  for (int index = 0; drive.read((char *)next.data(), 176 * 24); ++index) {
    f.origin = x;
    g.seed.assign(x.begin(), x.begin() + g.n);
    double scale = 0;
    for (int i = 0; i < 176; i++)
      g.seed[i] = next[i];
    if (!prev.empty()) {
      double c = 0, s = 0;
      for (int i = 0; i < 176; i++) {
        V v = x[i] - prev[i], d = next[i] - target[i];
        c += d.dot(v);
        s += v.sq();
      }
      scale = pred * std::clamp(c / std::max(1e-12, s), 0., 1.3);
      for (size_t i = 0; i < x.size(); ++i)
        x[i] += (x[i] - prev[i]) * scale;
    }
    prev = f.origin;
    target = next;
    f.solve(x, std::stoi(argv[4]));
    std::copy_n(x.begin(), g.n, prior.x.begin());
    std::copy_n(x.begin() + 2 * g.n, g.n, prior.d.begin());
    double err = 0, rms = 0;
    for (int i = 0; i < 176; i++) {
      double d = (x[i] - next[i]).norm();
      err = std::max(err, d);
      rms += d * d;
    }
    auto end = std::chrono::steady_clock::now();
    printf("FRAME %d %.2f s pred %.2f err %.3f rms %.3f motion %.3f\n", index,
           std::chrono::duration<double>(end - t0).count(), scale, err,
           sqrt(rms / 176), f.diff(x, prev));
    fflush(stdout);
    prior.write(
        (std::string(argv[3]) + std::to_string(index) + ".bin").c_str());
    if (err > 30)
      return 1;
  }
  return drive.gcount() != 0;
}
