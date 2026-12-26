// Called by reproduce.py. All windows are indices into the hashed guide.
#include "solver.h"

using Ranges = std::initializer_list<std::pair<int, int>>;
struct Driver {
  Trajectory guide{".work/physics/guide.bin"};
  Path p;
  Driver(const char *input) : p(guide, input) {}
  Solver make() {
    Solver s(guide.mesh, guide.frames[0].x);
    s.count = p.n;
    s.rest = guide.frames[0].x;
    s.second = true;
    return s;
  }
  template <class Fn> void parallel(Fn fn) {
    std::atomic<int> ix(p.pos.size() - 1);
    vector<std::thread> pool;
    for (int tid = 0; tid < 12; tid++)
      pool.emplace_back([&]() {
        auto s = make();
        for (int j; (j = ix--) > 0;)
          fn(s, j);
      });
    for (auto &t : pool)
      t.join();
  }
  void relax(int phase, const char *filtered) {
    auto aim = filtered ? Path(guide, filtered).pos : p.pos;
    parallel([&](Solver &s, int j) {
      auto t = guide.frames[j].t;
      if (t < 8.5 || (phase >= 2 && phase <= 3 && t < 10.02))
        return;
      s.second = phase != 0;
      int iterations[] = {240, 45, 65, 65, 120};
      double widths[] = {1.05, 1.065, 1.055, 1.055, 1.05};
      double powers[] = {700, 600, 1200, 1900, 1200};
      double weights[] = {0, .002, .001, .0008, .0002};
      s.clearance = widths[phase];
      s.basePOW = powers[phase];
      s.temporal = weights[phase];
      if (phase == 4) {
        const double dt = std::min(std::abs(t - 9.), std::abs(t - 17.));
        if (dt > .20)
          return;
        s.reach =
            2. / std::max(.001, .5 + .5 * cos(dt * 3.141592653589793 / .2));
        int a = j - 1, b = j + 1;
        double r =
            (t - guide.frames[a].t) / (guide.frames[b].t - guide.frames[a].t);
        s.tether = p.targets[j];
        for (int i = 0; i < 2 * p.n; i++)
          s.tether[i] += (aim[a][i] - p.targets[a][i]) * (1 - r) +
                         (aim[b][i] - p.targets[b][i]) * r;
      } else if (phase)
        s.tether = aim[j];
      p.pos[j] = s.step(p.pos[j], p.targets[j], iterations[phase]);
    });
  }
  // Continue one physical branch through the windows where independent
  // fits put the tucked leaves on opposite sides. Reversing the numerical
  // continuation never reverses the direction of playback.
  void trace(Ranges windows, double k, int iterations, double w) {
    auto s = make();
    s.basePOW = 2100;
    s.temporal = k;
    for (auto [a, b] : windows) {
      int dir = a < b ? 1 : -1;
      for (int j = a; j != b + dir; j += dir) {
        int last = j - dir;
        auto &g = p.targets[j], &h = p.targets[last], &prev = p.pos[last];
        s.tether = p.pos[j];
        for (int i = 0; i < 2 * p.n; i++) {
          V t = prev[i] + (g[i] - h[i]);
          s.tether[i] = p.pos[j][i] * (1 - w) + t * w;
        }
        p.pos[j] = s.step(prev, g, iterations);
      }
    }
  }
  // Even/odd updates make the two adjacent time segments part of the
  // fit. The independent checker subsequently covers all intermediate t.
  void refine(Ranges windows, double k, int iterations, double weight) {
    auto orig = p.pos;
    for (int pass = 0; pass < 8; pass++) {
      parallel([&](Solver &s, int j) {
        if (j % 2 != pass % 2)
          return;
        bool inside = false;
        for (auto [a, b] : windows)
          if (j >= a && j <= b)
            inside = true;
        if (!inside)
          return;
        s.basePOW = 2300;
        s.temporal = k;
        s.inertia = weight;
        s.tether = orig[j];
        s.neighbors.clear();
        s.neighbors.push_back(p.pos[j - 1]);
        if (j + 1 < (int)p.pos.size())
          s.neighbors.push_back(p.pos[j + 1]);
        p.pos[j] = s.step(p.pos[j], p.targets[j], iterations);
      });
    }
  }
  // Open both reverse folds progressively. Bias nested turn axes toward
  // alignment in a normal section, leaving axial slip unconstrained.
  // The last four passes couple even and odd knots. The constants are
  // numerical design parameters specific to this guide, not actuator data.
  void neck() {
    auto orig = p.pos;
    for (int pass = -2; pass < 5; pass++) {
      parallel([&](Solver &s, int j) {
        if (pass > 0 && (j % 2 != pass % 2))
          return;
        double dt = std::abs(guide.frames[j].t - 17.);
        if (dt >= .275)
          return;
        s.tether = orig[j];
        s.temporal = .0006;
        s.basePOW = 3200;
        double ramp = .5 + .5 * cos(3.141592653589793 * dt / .275);
        for (auto [a, b, c, d, u, v] : std::array<std::array<int, 6>, 2>{
                 {{80, 82, 92, 95, 83, 89}, {25, 28, 40, 44, 29, 36}}}) {
          auto &x = orig[j];
          V e = (x[b] - x[a]).unit();
          V y = (x[u] + x[v]) * .5 - x[a];
          V r = (y - e * y.dot(e)).unit();
          for (int k = 0; k < 2; k++) {
            int i = k == 0 ? a : b, h = k == 0 ? c : d;
            V correction = (x[h] - x[i] + r * .75);
            correction = correction - e * correction.dot(e);
            s.tether[i] += correction * (ramp * 1.5);
            s.tether[h] += correction * (-ramp * .25);
          }
        }
        s.neck = (pass == -2   ? .45
                  : pass == -1 ? .29
                               : .245) /
                 std::max(.001, ramp);
        s.reach = 2. / std::max(.001, .5 + .5 * cos(3.141592653589793 *
                                                    std::min(dt, .2) / .2));
        s.core = 3.25;
        s.targetGap = .078 * ramp;
        if (pass > 0) {
          s.inertia = 2.;
          s.neighbors = {p.pos[j - 1], p.pos[j + 1]};
        }
        p.pos[j] = s.step(p.pos[j], p.targets[j], pass > 0 ? 25 : 65);
      });
    }
  }
  // Leave room at the transverse fold and its intersecting sectors
  // while raising the upper corner. Fade the correction in both directions.
  void petal() {
    auto orig = p.pos;
    for (int pass = 0; pass < 5; pass++) {
      parallel([&](Solver &s, int j) {
        if (pass && (j % 2 != pass % 2))
          return;
        double dt = std::abs(guide.frames[j].t - 9.);
        if (dt >= .2)
          return;
        s.tether = orig[j];
        s.temporal = .0004;
        s.basePOW = 1800;
        double ramp = .5 + .5 * cos(3.141592653589793 * dt / .2);
        s.petal = true;
        s.core = 5;
        s.targetGap = .08 * ramp;
        s.reach = .8 / std::max(.001, ramp);
        if (pass) {
          s.inertia = 2.;
          s.neighbors = {p.pos[j - 1], p.pos[j + 1]};
        }
        p.pos[j] = s.step(p.pos[j], p.targets[j], pass ? 14 : 65);
      });
    }
  }
  // Warm start from the local solutions. Extend the rim constraints to
  // every vertex and alternate even/odd knots without a moving read target.
  void finish() {
    const auto seed = p.pos;
    enum Region { All, Refine, Branch, Tail };
    auto fit = [&](Region region, int mode, int passes, int iterations) {
      const auto orig = p.pos;
      for (int pass = 0; pass < passes; pass++)
        parallel([&](Solver &s, int j) {
          if (mode > 0 && j % 2 != pass % 2)
            return;
          const double t = guide.frames[j].t;
          const bool early = j >= 545 && j <= 750,
                     root = j >= 1002 && j <= 1045;
          if (region == Refine &&
              !((j >= 910 && j <= 951) || (j >= 1010 && j <= 1045) ||
                (j >= 1125 && j <= 1147)))
            return;
          if (region == Branch && !early && !root && !(j >= 925 && j <= 960))
            return;
          if (region == Tail && (j < 935 || j > 956))
            return;
          bool branch = region == Branch || region == Tail;
          s.full = true;
          s.splitX = 0;
          s.tuck =
              region == Tail ? .28 * sat(std::min(j - 935, 956 - j) / 4.) : 0;
          if (branch) {
            if (!mode)
              p.pos[j] = seed[j];
            if (early)
              s.splitX = .031 * sat(std::min(j - 545, 750 - j) / 12.);
            if (root)
              s.splitX = .009 * sat(std::min(j - 1002, 1045 - j) / 8.);
          }
          double blend = sat((t - 10) / 1.5);
          s.tether = orig[j];
          s.temporal = branch ? .00022 : .00010;
          s.basePOW = 42000;
          s.core = 2.6 + 6.9 * blend;
          s.targetGap = .079;
          s.reach = 2.;
          double rt = std::min(1., std::abs(t - 9.) / .2);
          s.reach = std::min(
              s.reach,
              .8 / std::max(.001, .5 + .5 * cos(3.141592653589793 * rt)));
          double dt = std::min(1., std::abs(t - 17.) / .275);
          double ramp = .5 + .5 * cos(3.141592653589793 * dt);
          s.neck = .245 / std::max(.001, ramp);
          s.throat = 3.25 / std::max(.001, ramp);
          if (mode > 0) {
            auto &x = p.pos[j];
            s.tether = x;
            if (j + 1 < (int)p.pos.size()) {
              auto &prev = p.pos[j - 1], &next = p.pos[j + 1];
              double w = (t - guide.frames[j - 1].t) /
                         (guide.frames[j + 1].t - guide.frames[j - 1].t);
              for (int i = 0; i < (int)x.size(); i++)
                s.tether[i] = p.targets[j][i] +
                              (prev[i] - p.targets[j - 1][i]) * (1 - w) +
                              (next[i] - p.targets[j + 1][i]) * w;
            }
            s.temporal = .002;
            if (mode == 2) {
              s.neighbors = {p.pos[j - 1]};
              if (j + 1 < (int)p.pos.size())
                s.neighbors.push_back(p.pos[j + 1]);
              s.inertia = branch ? 2 : 3;
            }
          }

          p.pos[j] = s.step(p.pos[j], p.targets[j], iterations);
        });
    };
    // Mode 0 fits each knot, 1 smooths correction fields and 2 also
    // includes fractional-time constraints in the minimization.
    fit(All, 0, 1, 75);
    fit(All, 1, 6, 22);
    fit(All, 2, 4, 12);
    fit(Refine, 2, 12, 22);
    fit(Branch, 0, 1, 110);
    fit(Branch, 2, 6, 16);
    fit(Tail, 0, 1, 110);
    fit(Tail, 2, 8, 16);
  }
};
int main(int argc, char **argv) {
  if (argc < 3)
    return 2;
  std::string task = argv[1];
  Driver driver(argc > 3 ? argv[3] : nullptr);
  if (task == "start")
    driver.relax(0, nullptr);
  else if (task == "finish")
    driver.finish();
  else if (task == "advance") {
    driver.trace({{921, 926}, {1000, 1030}, {1064, 1098}, {1157, 1204}}, .00044,
                 45, .32);
    driver.trace({{1105, 1051}}, .0004, 38, .65);
    driver.refine({{1012, 1046}, {1160, 1204}}, .0015, 20, 3);
    driver.refine({{1039, 1060}, {1171, 1181}}, .001, 22, 3);
    driver.refine({{1046, 1056}, {1171, 1181}}, .0005, 26, 4);
    driver.relax(4, nullptr);
    driver.neck();
    driver.petal();
  } else if (argc == 5 && (task == "1" || task == "2" || task == "3"))
    driver.relax(std::stoi(task), argv[4]);
  else
    return 2;
  driver.p.save(argv[2]);
}
