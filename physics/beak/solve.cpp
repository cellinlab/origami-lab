// Local re-fit within the same uncut specimen. Parameters are numerical
// weights for a constrained search, not measured constitutive constants.
#include "body/solve.h"

void guide(Fit &f, const char *file) {
  auto &g = f.g;
  std::ifstream input(file, std::ios::binary);
  input.exceptions(std::ios::badbit | std::ios::failbit);
  input.read((char *)g.seed.data(), 176 * sizeof(V));
  int count;
  input.read((char *)&count, 4);
  if (count != 5)
    throw std::runtime_error("guide size");
  f.actions.resize(count);
  for (auto &a : f.actions) {
    input.read((char *)a.ids, sizeof(a.ids));
    input.read((char *)a.w, sizeof(a.w));
    input.read((char *)&a.target, sizeof(V));
    input.read((char *)&a.gain, sizeof(double));
    for (int i : a.ids)
      if (i < 0 || i >= g.n)
        throw std::runtime_error("guide index");
  }
  for (int i = 0; i < g.n; ++i)
    f.mask[i] = g.rest[i].x < -29;
  f.jacobian = .38;
  f.lengthWeight = .00025;
  f.upperWeight = .00015;
  f.lengthSpring = .000005;
  f.cap = .0003;
  f.bend = .000001;
  f.reach = f.upper = 1.65;
  f.bulk = .012;
  f.shear = .012 * .09;
  f.contact = 500;
  f.power = 20000000;
  f.target = 1.037;
  f.stiff = 35;
  f.flex = .23;
  f.limit = .33;
  f.drive.control = .005;
  f.drive.tether = .000003;
  f.drive.damp = .003;
  f.drive.maxStep = 3.;
}

void repair(Fit &f, const Pose &x) {
  f.jacobian = .25;
  f.lengthWeight = .00012;
  f.upperWeight = .000075;
  f.lengthSpring = .000003;
  f.cap = .00004;
  f.bend = .0000005;
  f.reach = f.upper = 2.;
  f.bulk = .0006;
  f.shear = .000018;
  f.contact = 45;
  f.power = 7000000;
  f.target = 1.026;
  f.stiff = 3.5;
  f.flex = .012;
  f.limit = .45;
  f.drive.control = f.drive.tether = 1;
  f.drive.damp = .002;
  f.drive.maxStep = .2;
  auto &g = f.g;
  for (const auto &el : g.metrics) {
    auto [i, j, k] = el.f;
    V n = (x[j] - x[i]).cross(x[k] - x[i]).unit();
    bool bad = el.strain(x) > .016;
    for (auto v : el.f)
      bad = bad || n.dot(g.d[v]) < .0355 * 1.008;
    if (bad)
      for (auto v : el.f)
        f.mask[v] = 1;
  }
  // Include one ring around defects, without chasing a moving boundary.
  auto mask = f.mask;
  for (const auto &el : g.metrics)
    if (f.active(el.f))
      for (auto v : el.f)
        mask[v] = 1;
  f.mask = mask;
}

int main(int argc, char **argv) {
  if (argc != 3 && argc != 4)
    return 1;
  Grid g(argv[1]);
  if (g.n != 5403)
    throw std::runtime_error("expected step 17");
  Fit f(g);
  f.sliding = f.solid = f.project = f.local = true;
  f.gaugeGoal = 1.05;
  f.volumeWeight = .0001;
  f.catchGap = .077;
  f.lim = 1.2;
  f.fan = 0;
  f.lower = .4;
  f.drive.reg = .000002;
  f.drive.adaptive = true;
  f.mask.assign(g.n, 0);
  auto x = g.x;
  x.insert(x.end(), g.rest.begin(), g.rest.end());
  x.insert(x.end(), g.d.begin(), g.d.end());
  f.origin = x;
  auto seed = g.seed;
  g.seed = g.x;
  bool steering = argc == 4;
  if (steering)
    guide(f, argv[3]);
  else
    repair(f, x);
  if (std::count(f.mask.begin(), f.mask.end(), 1)) {
    f.solve(x, steering ? 24 : 12);
    std::copy_n(x.begin(), g.n, g.x.begin());
    std::copy_n(x.begin() + 2 * g.n, g.n, g.d.begin());
    if (!steering) {
      vector<double> ratios(g.n, 1.);
      for (auto &el : g.metrics) {
        auto [i, j, k] = el.f;
        V n = (x[j] - x[i]).cross(x[k] - x[i]).unit();
        for (int v : el.f)
          ratios[v] = std::max(ratios[v], .0355 * 1.007 / n.dot(g.d[v]));
      }
      for (int i = 0; i < g.n; ++i)
        g.d[i] = g.d[i] * ratios[i];
    }
  }
  g.seed = seed;
  g.write(argv[2]);
}
