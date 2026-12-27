#include "body/body.h"
#include <fstream>
using namespace shell;
using namespace std;
using body::half;

double det(V a, V b, V c) { return a.cross(b).dot(c); }
struct Limits {
  double lo = 1, hi = 1;
  void update(V a, V b, V c) {
    double xx = a.sq(), yy = b.sq(), zz = c.sq(), xy = a.dot(b), xz = a.dot(c),
           yz = b.dot(c);
    double q = (xx + yy + zz) / 3, x = xx - q, y = yy - q, z = zz - q;
    double p =
        sqrt((x * x + y * y + z * z + 2 * (xy * xy + xz * xz + yz * yz)) / 6);
    if (p < 1e-12) {
      hi = max(hi, q + 2 * p);
      lo = min(lo, q - 2 * p);
      return;
    }
    double d = (x * y * z + 2 * xy * xz * yz - x * yz * yz - y * xz * xz -
                z * xy * xy) /
               (p * p * p);
    double ang = acos(clamp(d * .5, -1., 1.)) / 3;
    hi = max(hi, q + 2 * p * cos(ang));
    lo = min(lo, q + 2 * p * cos(ang + 2 * M_PI / 3));
  }
  void skin(V a, V b) {
    double x = a.sq(), y = b.sq(), z = a.dot(b),
           r = sqrt((x - y) * (x - y) + 4 * z * z);
    hi = max(hi, .5 * (x + y + r));
    lo = min(lo, .5 * (x + y - r));
  }
};
struct Result {
  Limits tet, skin, wed;
  double mindet = 1, maxdet = 1;
  void check(Tri f, const Pose &u, const Pose &x, const Pose &d) {
    sort(f.begin(), f.end());

    for (int k = 0; k < 3; k++) {
      int i = f[k], j = f[(k + 1) % 3], l = f[(k + 2) % 3];
      V a = u[j] - u[i], b = u[l] - u[i];
      double r = a.cross(b).z;
      V v = d[i] * (1 / half);
      auto basis = [&](int y, int z) {
        V e = x[j] - x[i] + (d[j] - d[i]) * y,
          g = x[l] - x[i] + (d[l] - d[i]) * z;
        V A = (e * b.y - g * a.y) * (1. / r),
          B = (g * a.x - e * b.x) * (1. / r);
        double h = det(A, B, v);
        mindet = min(mindet, h);
        maxdet = max(maxdet, h);
        if (y == z) {
          skin.skin(A, B);
          wed.update(A, B, v);
        }
        if ((j < i ? 1 : -1) == y && (l < i ? 1 : -1) == z) {
          Limits tt;
          tt.update(A, B, v);
          tet.lo = min(tet.lo, tt.lo);
          tet.hi = max(tet.hi, tt.hi);
        }
      };
      basis(1, 1);
      basis(-1, -1);
      if (k == 1)
        basis(-1, 1);
    }
  }
};
struct Model {
  vector<Tri> f;
  int n;
  Pose u;
  vector<Pose> x, d, delta;
  vector<double> alpha;
  vector<vector<int>> touching;
  void read(int argc, char **argv) {
    ifstream diff(argv[2], ios::binary);
    diff.exceptions(ios::failbit | ios::badbit);
    for (int k = 4; k < argc; k++) {
      body::Sheet source(argv[k]);
      if (k == 4) {
        n = source.n;
        f = source.mesh.faces;
        u = std::move(source.rest);
      } else if (source.mesh.faces != f || n != source.n)
        throw runtime_error("Topology changed");
      x.push_back(std::move(source.x));
      d.push_back(std::move(source.d));
      delta.emplace_back(n);
      diff.read((char *)delta.back().data(), n * sizeof(V));
      for (auto v : delta.back())
        if (!isfinite(v.sq()))
          throw runtime_error("Nonfinite proposed move");
    }
    if (diff.peek() != EOF)
      throw runtime_error("Trailing delta bytes");
    touching.resize(n);
    int a = 0;
    for (auto t : f) {
      for (auto i : t)
        touching[i].push_back(a);
      a++;
    }
    alpha.resize(n, 1);
  }
  // These are local search heuristics. Recheck the decoded trajectory
  // independently for continuous collision, gauge and material strain.
  void solve(bool second) {
    double relax = second ? .03 : .10;
    constexpr double maxturn = .01;

    bool petal = n == 10510;
    vector<int> visit(f.size(), 1);
    Pose z(n);
    vector<vector<Result>> before(x.size(), vector<Result>(f.size()));
    for (int k = 0; k < x.size(); k++)
      for (int t = 0; t < f.size(); t++)
        before[k][t].check(f[t], u, x[k], d[k]);
    for (int round = 1; round <= 25; round++) {
      vector<int> changed(n, 0);
      int bad = 0;
      for (int t = 0; t < f.size(); t++)
        if (visit[t] >= round) {
          for (int k = 0; k < x.size(); k++) {
            bool ok = true;
            auto tri = f[t];
            for (int i : tri) {
              z[i] = d[k][i] + delta[k][i] * alpha[i];
              if (z[i].norm() > d[k][i].norm() + maxturn * half)
                ok = false;
            }
            auto &base = before[k][t];
            Result q;
            q.check(f[t], u, x[k], z);
            auto within = [&](Limits b, Limits a, double lo, double hi) {
              return sqrt(max(0., a.lo)) + 1e-12 >=
                         max(min(lo, sqrt(b.lo) * (second ? .993 : 1.)),
                             sqrt(b.lo) - relax) &&
                     sqrt(a.hi) <=
                         min(max(hi, sqrt(b.hi) * (second ? 1.002 : 1.)),
                             sqrt(b.hi) + relax) +
                             1e-12;
            };
            if (!within(base.tet, q.tet, .23, petal ? 2.75 : 2.63) ||
                !within(base.skin, q.skin, .57, 1.45) ||
                !within(base.wed, q.wed, .2, petal ? 2.93 : 2.75) ||
                q.mindet + 1e-12 < (second ? min(.2, base.mindet * .995)
                                           : min(.34, base.mindet)) ||
                q.maxdet > max(2.85, base.maxdet) + 1e-12 || !ok) {
              for (int i : tri)
                changed[i] = 1;
              bad++;
              break;
            }
          }
        }
      if (!bad)
        return;
      // Apply the same attenuation for this material vertex at all times.

      for (int i = 0; i < n; i++)
        if (changed[i]) {
          alpha[i] = round < 19 && alpha[i] > .002 ? alpha[i] * .5 : 0;
          for (int t : touching[i])
            visit[t] = round + 1;
        }
    }
    throw runtime_error("Backtracking failed");
  }
};
int main(int argc, char **argv) {
  if (argc < 5 || (string(argv[3]) != "1" && string(argv[3]) != "2"))
    return 1;
  Model model;
  model.read(argc, argv);
  model.solve(string(argv[3]) == "2");
  ofstream out(argv[1], ios::binary);
  out.exceptions(ios::failbit | ios::badbit);
  out.write((char *)model.alpha.data(), model.n * 8);
}
