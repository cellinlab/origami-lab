#include "rims.h"
#include "solver.h"
// Final spacing pass on already feasible nonincident motion. Alternate
// independent knots. Backtrack against both interpolated segments using
// the actual Float32 positions sent to the viewer.
struct Filter {
  Trajectory guide{".work/physics/guide.bin"};
  Path p;
  vector<Hinge> h = hingesOf(guide.mesh);
  const vector<rims::Cut> nearPairs = rims::cuts(guide.mesh);
  Filter(const char *source) : p(guide, source) {}
  template <class Fn> void run(Fn fn) {
    std::atomic<int> ix(p.pos.size() - 1);
    vector<std::thread> pool;
    for (int t = 0; t < 10; ++t)
      pool.emplace_back([&]() {
        Solver s(guide.mesh, guide.frames[0].x);
        s.count = p.n;
        s.rest = guide.frames[0].x;
        s.second = s.full = s.protect = true;
        for (int j; (j = ix--) > 0;)
          fn(s, j);
      });
    for (auto &t : pool)
      t.join();
  }
  bool test(const Pose &x, const Pose &y, double t) const {
    Pose a(p.n), b(p.n);
    auto cast = [](V v) -> V { return {float(v.x), float(v.y), float(v.z)}; };
    for (int i = 0; i < p.n; ++i) {
      a[i] = cast(x[i]);
      b[i] = cast(y[i]);
    }
    // A cheap fit screen. metric.cpp independently checks whole
    // intervals and the boundary map after serialization.
    double threshold = t < 10 ? .0104 : t <= 17 ? .0158 : .0168;
    if (t > 16.2 && t < 17.2)
      threshold = .0147;
    for (int i = 0; i < p.n; i++)
      if ((x[i + p.n] - y[i + p.n]).sq() > 1.02)
        return false;
    Pose u = x, v = y;
    for (int i = 0; i < p.n; ++i) {
      u[i] = a[i];
      v[i] = b[i];
    }
    for (double fraction : {0., .5, 1.}) {
      Pose tmp = u;
      if (fraction > 0)
        for (int i = 0; i < 2 * p.n; i++)
          tmp[i] = u[i] * (1 - fraction) + v[i] * fraction;
      for (auto tri : guide.mesh.faces) {
        Metric m({tri[0] + p.n, tri[1] + p.n, tri[2] + p.n}, tmp);
        m.f = tri;
        if (m.strain(tmp) > threshold)
          return false;
      }
    }
    for (auto ids : h)
      if (!hingeClear(gather(a, {ids, 2}), gather(b, {ids, 2}), .07100002))
        return false;
    Hit hit;
    for (auto k : guide.mesh.pairs(a, b, .081))
      if (sweep(gather(a, k), gather(b, k), k.cut, .07100002, hit))
        return false;
    Frame start{0, a}, end{1, b};
    rims::Row row;
    for (const auto &pair : nearPairs) {
      row.add(pair, start, end, t < 10 ? 3. : 10., .071);
      if (row.unknown || row.shortRim)
        return false;
    }
    return true;
  }
  void fit(double radius, int passes, int iters, double stiffness, double kt,
           bool steer = false) {
    for (int pass = 0; pass < passes; pass++) {
      std::atomic<int> back(0), stuck(0);
      run([&](Solver &s, int j) {
        auto &f = guide.frames;
        const double t = f[j].t;
        double transition =
            std::max(0., std::min(1., 1. - std::min(std::abs(t - 9.) / .66,
                                                    std::abs(t - 17.) / .86)));
        if (j % 2 != pass % 2 || t < 5.85)
          return;
        if (steer) {
          // Four windows in the hashed guide where the 10 mm cut failed
          // between knots. The whole sequence is checked after the refit.
          double off = std::min({std::abs(j - 918.5), std::abs(j - 1035.5),
                                 std::abs(j - 1094.5), std::abs(j - 1160.5)});
          if (off > 3.1)
            return;
          s.beak = j > 1150;
          s.separation = .024 * sat((3.5 - off) / (s.beak ? 2. : 2.5));
        }
        double ramp9 = .5 + .5 * cos(3.141592653589793 *
                                     std::min(1., std::abs(t - 9.) / .38));
        double r = .5 + .5 * cos(3.141592653589793 *
                                 std::min(1., std::abs(t - 17.) / .31));
        s.tuck = (j >= 935 && j <= 956)
                     ? .28 * sat(std::min(j - 935, 956 - j) / 4.)
                     : 0;
        s.splitX = (j >= 1002 && j <= 1045)
                       ? .009 * sat(std::min(j - 1002, 1045 - j) / 8.)
                   : (j >= 545 && j <= 750)
                       ? .031 * sat(std::min(j - 545, 750 - j) / 12.)
                       : 0;
        double v = sat((t - 10) / 1.4);
        s.core = steer ? 8.3 : 1.72 + (radius - 1.72) * v;
        s.targetGap = .079;
        if (transition > 0)
          s.local = (t < 10 ? 1.11 : 3.2) /
                    (.5 - .5 * cos(3.141592653589793 * transition));
        else
          s.local = 1.e6;
        s.reach = std::min(.60 + .62 * v, .58 / std::max(.001, ramp9));
        s.neck = .209 / std::max(.001, r);
        s.throat = 3.25 / std::max(.001, r);
        auto &x = p.pos[j];
        s.tether = x;
        s.neighbors = {p.pos[j - 1]};
        if (j + 1 < (int)p.pos.size()) {
          s.neighbors.push_back(p.pos[j + 1]);
          double w = (t - f[j - 1].t) / (f[j + 1].t - f[j - 1].t);
          for (int i = 0; i < x.size(); i++)
            s.tether[i] = p.targets[j][i] +
                          (p.pos[j - 1][i] - p.targets[j - 1][i]) * (1 - w) +
                          (p.pos[j + 1][i] - p.targets[j + 1][i]) * w;
        }
        s.temporal = kt;
        s.inertia = 2;
        s.basePOW = stiffness;
        auto y = s.step(x, p.targets[j], iters);
        // The initial repair can require both ends of an already
        // colliding interval to move before either side can be cleared.
        if (steer && pass < 4) {
          x = y;
          return;
        }
        for (int k = 0; k < 10; ++k) {
          if (test(s.neighbors[0], y, t) &&
              (s.neighbors.size() == 1 || test(y, s.neighbors[1], t))) {
            x = y;
            return;
          }
          if (!k)
            back++;
          for (int i = 0; i < x.size(); i++)
            y[i] = (x[i] + y[i]) * .5;
        }
        stuck++;
      });
      std::fprintf(stderr, "rim %.2f pass %d, damped %d, unchanged %d\n",
                   radius, pass, back.load(), stuck.load());
    }
  }
};
int main(int argc, char **argv) {
  if (argc != 3)
    return 2;
  Filter d(argv[1]);
  d.fit(4.6, 6, 14, 125000, .002);
  d.fit(2.75, 6, 14, 145000, .0016);
  d.fit(8.3, 10, 22, 120000, .0013, true);
  d.p.save(argv[2]);
}
