#include "body.h"
#include "rolling/metric.h"
#include "rolling/rims.h"
#include "tree.h"
using namespace body;
namespace {
using Quad = array<V, 3>;
using Cubic = array<double, 4>;
Quad cross(V x, V y, V u, V v) {
  return {x.cross(u), (x.cross(v) + y.cross(u)) * .5, y.cross(v)};
}
Cubic dot(Quad n, V u, V v) {
  return {n[0].dot(u), (n[0].dot(v) + 2 * n[1].dot(u)) / 3,
          (n[2].dot(u) + 2 * n[1].dot(v)) / 3, n[2].dot(v)};
}
double low(const Cubic &q) { return *std::min_element(q.begin(), q.end()); }
Quad normal(Tri f, const Pose &a, const Pose &b) {
  auto [i, j, k] = f;
  return cross(a[j] - a[i], b[j] - b[i], a[k] - a[i], b[k] - b[i]);
}
// Bound the signed volume of one tetrahedron over a linear time span.
Cubic volume(array<int, 4> t, const Pose &a, const Pose &b) {
  auto [i, j, k, l] = t;
  return dot(normal({i, j, k}, a, b), a[l] - a[i], b[l] - b[i]);
}
// Keep endpoint-only checks from accidentally passing as a time sweep.
// Both ends of each counterexample are individually admissible.
void regression() {
  rims::Shape p{V{.1, .1, 1}, V{.4, .1, 1}, V{}, V{1, 0, 0}, V{0, 1, 0}};
  auto q = p;
  q[0].z = q[1].z = -3;
  auto check = [](const auto &l, const auto &r) {
    return rims::check(l, r, rims::closestRim(l), rims::closestRim(r), 1e-9);
  };
  auto h = check(p, q);
  if (check(p, p).flag || check(q, q).flag || !h.flag || h.unknown ||
      h.t != .25)
    throw std::runtime_error("Missed an interior edge crossing");
  Pose a = {{}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}},
       b = {{}, {-1, 0, 0}, {0, -1, 0}, {0, 0, 1}};
  auto v = volume({0, 1, 2, 3}, a, b);
  if (v[0] <= 0 || v[3] <= 0 || low(v) > 0)
    throw std::runtime_error("Missed a collapsed tetrahedron");
  Four src = {V{}, V{1, 0, 0}, V{0, 1, 0}, V{0, 1, 1}}, dst = src;
  dst[3].z = -1;
  if (!hingeClear(src, src, 0) || !hingeClear(dst, dst, 0) ||
      hingeClear(src, dst, 0))
    throw std::runtime_error("Missed a shared-edge fold-over");
}
struct Audit {
  int failed = 0, uncertain = 0, inverted = 0, hinge = 0;
  long tested = 0;
  double minGauge = 1e9, maxGauge = 0, maxDirector = 0, jMin = 1e9, jMax = 0;
  double minSkin = 1e9, maxSkin = 0;
  Stats stretch;
  void shape(const Sheet &a, const Sheet &b, const Boundary &front,
             const Boundary &back) {
    verifySquare(a.rest, b.rest);
    for (int k = 0; k < a.mesh.faces.size(); k++) {
      Tri f = a.mesh.faces[k];
      State l(a.x, a.rest, f), r(b.x, b.rest, f);
      stretch.visit(l, r);
      // The area of a spatial triangle uses the norm of the normal,
      // while the flat reference is planar and consistently oriented.
      auto n = normal(f, a.x, b.x), u = normal(f, a.rest, b.rest);
      double lo = 1e30, ua = 1e30;
      for (auto v : n) {
        lo = std::min(lo, v.dot(n[0].unit()));
      }
      for (auto v : u) {
        ua = std::min(ua, v.z);
      }
      if (!(lo > 0 && ua > 0))
        throw std::runtime_error("Subdivide this interval");
      // Degree-elevate the denominators. The ratio of two Bernstein
      // polynomials lies in the hull of their coefficient ratios when
      // the denominator has strictly positive coefficients.
      auto elevate = [](double a, double b, double c) -> Cubic {
        return {a, (a + 2 * b) / 3, (2 * b + c) / 3, c};
      };
      auto ref = elevate(u[0].z, u[1].z, u[2].z);
      auto upper = elevate(n[0].norm(), n[1].norm(), n[2].norm());
      auto lower = dot(n, n[0].unit(), n[0].unit());
      for (int i : f) {
        auto gauge = dot(n, a.d[i], b.d[i]);
        for (int t = 0; t < 4; t++) {
          minGauge = std::min(
              minGauge, 2 * gauge[t] / (gauge[t] < 0 ? lower[t] : upper[t]));
          maxGauge = std::max(maxGauge, 2 * gauge[t] / lower[t]);
        }
        maxDirector =
            std::max({maxDirector, 2 * a.d[i].norm(), 2 * b.d[i].norm()});
      }
      for (int j = 0; j < 3; j++) {
        auto v = volume(front.tets[k * 3 + j], front.p, back.p);
        if (low(v) <= 1e-14)
          inverted++;
        for (int t = 0; t < 4; t++) {
          jMin = std::min(jMin, v[t] / (2 * half * ref[t]));
          jMax = std::max(jMax, v[t] / (2 * half * ref[t]));
        }
      }
      for (int j = 0; j < 2; j++) {
        auto layer = [&](const Sheet &s, const Pose &p) {
          State q(s.x, s.rest, f);
          int offset = j * s.n;
          for (int i = 0; i < 2; i++)
            q.x[i] = p[f[i + 1] + offset] - p[f[0] + offset];
          return q;
        };
        Stats skins;
        skins.visit(layer(a, front.p), layer(b, back.p));
        minSkin = std::min(minSkin, 1 - skins.compression);
        maxSkin = std::max(maxSkin, 1 + skins.extension);
      }
    }
  }
  // A swept AABB only rejects impossible pairs. All six directed edges are
  // checked against the other triangle. With one shared vertex it suffices
  // to test the opposite edges. With two we bound the opening about that edge.
  void surface(const Mesh &m, const Pose &p, const Pose &q) {
    vector<Box> boxes;
    for (auto f : m.faces) {
      Box b{p[f[0]], p[f[0]]};
      for (int i : f) {
        b.include(p[i]);
        b.include(q[i]);
      }
      b.pad(1e-9);
      boxes.push_back(b);
    }
    Tree tr(std::move(boxes));
    for (int i = 0; i < m.faces.size(); i++) {
      auto visit = [&](int j) {
        if (i >= j)
          return;
        Tri a = m.faces[i], b = m.faces[j];
        auto common = [&](int k) {
          return k == b[0] || k == b[1] || k == b[2];
        };
        auto co = std::partition(a.begin(), a.end(), common) - a.begin();
        if (co >= 2)
          return;
        tested++;
        auto test = [&](int u, int v, Tri t) {
          auto at = [&](auto &x) -> rims::Shape {
            return {x[u], x[v], x[t[0]], x[t[1]], x[t[2]]};
          };
          auto l = at(p), r = at(q);
          auto c = rims::closestRim(l), d = rims::closestRim(r);
          auto h = rims::check(l, r, c, d, 1e-9);
          if (h.flag) {
            if (h.unknown)
              uncertain++;
            else
              failed++;
          }
          return !h.flag;
        };
        if (co == 1) {
          std::partition(b.begin(), b.end(), [&](int k) { return k == a[0]; });
          if (test(a[1], a[2], b))
            test(b[1], b[2], a);
        } else
          for (int l = 0; l < 3; l++)
            if (!test(a[l], a[(l + 1) % 3], b) ||
                !test(b[l], b[(l + 1) % 3], a))
              break;
      };
      tr.visit(tr.boxes[i], visit);
    }
    for (auto h : hingesOf(m))
      if (!hingeClear(gather(p, {h, 2}), gather(q, {h, 2}), 0))
        hinge++;
  }
  bool run(const Sheet &a, const Sheet &b) {
    if (a.n != b.n || a.mesh.faces != b.mesh.faces)
      throw std::runtime_error("Connectivity changed");
    Boundary s(a), t(b);
    shape(a, b, s, t);
    surface(s.mesh, s.p, t.p);
    std::cout << std::setprecision(12) << "{\"nodes\":" << a.n
              << ",\"faces\":" << a.mesh.faces.size()
              << ",\"tetrahedra\":" << s.tets.size()
              << ",\"boundary\":" << s.mesh.faces.size()
              << ",\"tested\":" << tested << ",\"failed\":" << failed
              << ",\"uncertain\":" << uncertain << ",\"hinges\":" << hinge
              << ",\"inverted\":" << inverted << ",\"gauge\":[" << minGauge
              << "," << maxGauge << "],\"director\":" << maxDirector
              << ",\"jacobian\":[" << jMin << "," << jMax << "],\"skin\":["
              << minSkin << "," << maxSkin << "],\"strain\":["
              << stretch.compression << "," << stretch.extension << "]}\n";
    return failed + uncertain + hinge + inverted == 0 && minGauge >= 2 * half &&
           std::max(stretch.extension, stretch.compression) < .02;
  }
};
} // namespace
int main(int argc, char **argv) {
  if (argc < 2)
    return 2;
  regression();
  bool clear = true;
  for (int j = 1; j < argc; j++) {
    Sheet a(argv[j]);
    if (j == 1)
      clear = Audit{}.run(a, a);
    else
      clear = Audit{}.run(Sheet(argv[j - 1]), a) && clear;
  }
  return clear ? 0 : 1;
}
