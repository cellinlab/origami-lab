#include "body/solve.h"
int main(int argc, char **argv) {
  const bool join = argc == 5 && std::string(argv[4]) == "--join";
  if (argc != 4 && !join)
    return 1;
  Grid g(argv[1]);
  Fit f(g);
  if (g.n != 4765 && g.n != 5403)
    throw std::runtime_error("wrong original sheet");
  const bool petal = g.n == 4765;
  // All parameters are penalties for a geometric search. They are not
  // physical properties such as stiffness or friction.
  f.boundWeight = 28000;
  f.midLimit = .0128;
  f.sliding = f.solid = f.project = f.local = true;
  f.gaugeGoal = 1.06;
  f.volumeWeight = 1.e-5;
  f.catchGap = .020;
  f.lim = petal ? 2.05 : 1.96 - .1;
  f.fan = .01;
  f.cone = cos(petal ? 2.15 : 1.96);
  f.lower = .36;
  f.drive.reg = .000002;
  f.drive.adaptive = true;
  f.mask.assign(g.n, 0);
  std::ifstream input(argv[2]);
  int i;
  if (!input)
    throw std::runtime_error("mask missing");
  if (join) {
    // Soft targets on four points, still subject to contact and strain.
    for (int j = 0; j < 4; ++j) {
      Fit::Action a{};
      if (!(input >> a.ids[0] >> a.target.x >> a.target.y >> a.target.z) ||
          a.ids[0] < 0 || a.ids[0] >= g.n)
        throw std::runtime_error("invalid panel anchor");
      a.w[0] = 1;
      a.gain = 55;
      f.actions.push_back(a);
    }
  }
  while (input >> i)
    f.mask.at(i) = 1;
  if (!input.eof() || !std::count(f.mask.begin(), f.mask.end(), 1))
    throw std::runtime_error("bad mask");
  auto x = g.x;
  x.insert(x.end(), g.rest.begin(), g.rest.end());
  x.insert(x.end(), g.d.begin(), g.d.end());
  f.origin = x;
  auto seed = g.seed;
  g.seed = g.x;
  f.jacobian = .32;
  f.lengthWeight = .0001;
  f.upperWeight = 1.e-5;
  f.lengthSpring = .000003;
  f.cap = .28;
  f.bend = .0000005;
  f.reach = f.upper = petal ? 2.50 : 2.15;
  f.bulk = .074;
  f.shear = 1.e-6;
  f.contact = 1250;
  f.power = 120000;
  f.target = 1.02;
  f.stiff = 300;
  f.flex = .002;
  f.limit = .55;
  f.drive.control = f.drive.tether = .035;
  f.drive.damp = .002;
  f.drive.maxStep = .2;
  if (join) {
    f.fan = petal ? .01 : .018;
    f.cone = cos(petal ? 1.95 : 1.94);
    f.lim = petal ? 1.9 : 1.84;
    f.reach = petal ? 2.24 : 1.98;
    f.upper = petal ? 2.21 : 2.10;
    f.lengthWeight = petal ? .0007 : .0005;
    f.bulk = petal ? .1 : .05;
    f.boundWeight = petal ? 90000 : 110000;
    f.midLimit = petal ? .0125 : .0118;
    f.stretch = 1;
    f.target = 1.016;
  }
  f.solve(x, join ? 45 : 40);
  std::copy_n(x.begin(), g.n, g.x.begin());
  std::copy_n(x.begin() + 2 * g.n, g.n, g.d.begin());
  vector<double> ratios(g.n, 1.);
  for (auto &el : g.metrics) {
    auto [i, j, k] = el.f;
    V n = (x[j] - x[i]).cross(x[k] - x[i]).unit();
    for (int v : el.f)
      if (f.freeNode(v))
        ratios[v] = std::max(ratios[v], .0355 * 1.007 / n.dot(g.d[v]));
  }
  for (int i = 0; i < g.n; ++i)
    g.d[i] = g.d[i] * ratios[i];
  g.seed = seed;
  g.write(argv[3]);
}
