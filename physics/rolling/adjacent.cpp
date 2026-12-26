// Continuous check on pairs commonly excluded because they share mesh nodes.
// Clip a corner or a strip along the common edge. If the cut segment stays
// at least d from the opposite triangle, so does the entire retained part:
// scale a hypothetical violating pair toward the shared vertex until the
// first point lies on the cut. Run both directed tests.
#include "../mesh_io.h"
#include <iomanip>
#include <iostream>
using namespace shell;
namespace {
struct Cut {
  int left, right;
  Tri a, b;
  int common;
};
vector<Cut> cuts(const Mesh &m) {
  vector<Cut> out;
  for (int i = 0; i < (int)m.faces.size(); ++i)
    for (int j = 0; j < (int)m.faces.size(); ++j)
      if (i != j) {
        auto a = m.faces[i], b = m.faces[j];
        auto before = [&](int k) {
          return std::find(b.begin(), b.end(), k) != b.end();
        };
        auto n = std::partition(a.begin(), a.end(), before) - a.begin();
        if (n == 1 || n == 2)
          out.push_back({i, j, a, b, int(n)});
      }
  return out;
}
using Shape =
    array<V, 5>; // cut segment, then the three points of the other face
struct Witness {
  double sq = 1e30;
  V diff, at;
};
// Vertex/face and edge/edge candidates supply a separating direction.
// Only a successful proof on the full convex pair may conclude separation.
Witness closestRim(const Shape &p) {
  Witness w;
  for (int i = 0; i < 2; i++) {
    auto r = closest({p[i], p[2], p[3], p[4]}, 1);
    if (r.d2 < w.sq)
      w = {r.d2, r.diff, p[i]};
  }
  for (int k = 0; k < 3; k++) {
    auto r = closest({p[0], p[1], p[2 + k], p[2 + (k + 1) % 3]}, 2);
    if (r.d2 < w.sq)
      w = {r.d2, r.diff, p[0] * r.w[0] + p[1] * r.w[1]};
  }
  return w;
}
bool separate(const Shape &a, const Shape &b, V u, V v, double gap) {
  for (int i : {0, 1})
    for (int j : {2, 3, 4}) {
      V x = a[i] - a[j], y = b[i] - b[j];
      // The linearly interpolated unit directions have norm at most 1.
      // All three Bernstein coefficients must exceed the clearance.
      if (std::min({x.dot(u), y.dot(v), .5 * (x.dot(v) + y.dot(u))}) <= gap)
        return false;
    }
  return true;
}
struct Result {
  bool flag = false, unknown = false;
  double t = 0;
  Witness at;
};
Result check(const Shape &a, const Shape &b, Witness q, Witness r, double gap,
             double lo = 0, double hi = 1, int depth = 0) {
  if (q.sq <= gap * gap)
    return {true, false, lo, q};
  if (r.sq <= gap * gap)
    return {true, false, hi, r};
  if (separate(a, b, q.diff.unit(), r.diff.unit(), gap))
    return {};
  if (depth == 23)
    return {true, true, lo, q};
  Shape m;
  for (int i = 0; i < 5; i++)
    m[i] = (a[i] + b[i]) * .5;
  auto s = closestRim(m);
  auto left = check(a, m, q, s, gap, lo, (lo + hi) * .5, depth + 1);
  if (left.flag)
    return left;
  return check(m, b, s, r, gap, (lo + hi) * .5, hi, depth + 1);
}
struct Row {
  int tested = 0, shortRim = 0, unknown = 0, beyond = 0;
  double far = 0, time = 0, gap = 0;
  int left = -1, right = -1;
  void add(const Cut &cut, const Frame &a, const Frame &b, double radius,
           double d) {
    auto [i, j, k] = cut.a;
    auto [u, v, w] = cut.b;
    V e = a.x[j] - a.x[i], f = b.x[j] - b.x[i], g = a.x[k] - a.x[i],
      h = b.x[k] - b.x[i];
    double l, t;
    if (cut.common == 1) {
      l = std::max(e.norm(), f.norm());
      t = std::max(g.norm(), h.norm());
      if (std::max(l, t) <= radius)
        return;
      // Both moving endpoints of the cut remain inside the sphere.
      // This chord conservatively retains extra material inside it.
      l = std::min(1., radius / l);
      t = std::min(1., radius / t);
    } else {
      // A fixed interpolation fraction along the edge gives an affine
      // vector whose norm bounds the triangle altitude throughout the step.
      double z = (e + f).dot(g + h) / (e + f).sq();
      double upper = std::max((g - e * z).norm(), (h - f * z).norm());
      if (upper <= radius)
        return;
      l = t = radius / upper;
    }
    auto shape = [&](const Pose &p) -> Shape {
      V s = p[i] * (1 - l) + p[cut.common == 1 ? j : k] * l;
      V q = p[cut.common == 1 ? i : j] * (1 - t) + p[k] * t;
      return {s, q, p[u], p[v], p[w]};
    };
    auto x = shape(a.x), y = shape(b.x);
    tested++;
    auto res = check(x, y, closestRim(x), closestRim(y), d + 1e-8);
    if (!res.flag)
      return;
    if (res.unknown) {
      unknown++;
      return;
    }
    shortRim++;
    auto interp = [&](int id) {
      return a.x[id] * (1 - res.t) + b.x[id] * res.t;
    };
    V diff = res.at.at - interp(i);
    if (cut.common == 2) {
      V axis = (interp(j) - interp(i)).unit();
      diff -= axis * axis.dot(diff);
    }
    // The chord/rim can be inside the requested radius. Recover an
    // actual witness outside it by scaling both points away from the
    // common vertex, staying in each triangle. Do not extrapolate.
    V origin = interp(i), other = res.at.at - res.at.diff;
    auto available = [&](V point, Tri ids) {
      int m = ids[0] == i ? ids[1] : ids[0], n = ids[2] == i ? ids[1] : ids[2];
      V A = interp(m) - origin, B = interp(n) - origin, P = point - origin;
      V norm = A.cross(B);
      double sum = (P.cross(B) + A.cross(P)).dot(norm) / norm.sq();
      return 1 / std::max(1.e-10, sum);
    };
    double scale =
        std::min({available(res.at.at, cut.a), available(other, cut.b),
                  (d - 1e-7) / std::max(1.e-12, sqrt(res.at.sq))}) *
        (1 - 1.e-9);
    double away = diff.norm() * scale;
    if (away > radius + 1e-7) {
      beyond++;
      if (away > far) {
        far = away;
        time = a.t + (b.t - a.t) * res.t;
        gap = sqrt(res.at.sq) * scale;
        left = cut.left;
        right = cut.right;
      }
    }
  }
  void output() const {
    std::cout << "{\"tested\":" << tested << ",\"shortRim\":" << shortRim
              << ",\"unknown\":" << unknown << ",\"beyond\":" << beyond
              << ",\"far\":" << far << ",\"time\":" << time
              << ",\"gap\":" << gap << ",\"faces\":[" << left << "," << right
              << "]}";
  }
};
void tests() {
  Shape a = {V{.1, .1, -1}, V{.5, .1, -1}, V{}, V{1, 0, 0}, V{0, 1, 0}}, b = a;
  b[0].z = b[1].z = 1;
  auto crossing = check(a, b, closestRim(a), closestRim(b), .071);
  if (!crossing.flag || crossing.unknown || crossing.t != .5)
    throw std::runtime_error("hidden crossing");
  b[0].z = b[1].z = -.072;
  if (check(a, b, closestRim(a), closestRim(b), .071).flag)
    throw std::runtime_error("separated cut");
  // Two nearly coincident fans folded back at the same vertex.
  Frame f{0, {{}, {10, 0, 0}, {0, 10, 0}, {10, 0, .1}, {0, 10, .1}}};
  Row r;
  r.add({0, 1, {0, 1, 2}, {0, 3, 4}, 1}, f, f, 2., .071);
  if (r.beyond != 1 || r.far <= 2. || r.gap >= .071)
    throw std::runtime_error("vertex fan");
  Row edge;
  edge.add({0, 1, {0, 1, 2}, {0, 1, 4}, 2}, f, f, 1., .071);
  if (edge.beyond != 1 || edge.far <= 1.)
    throw std::runtime_error("closed fold");
}
} // namespace
int main(int argc, char **argv) {
  if (argc != 5)
    return 2;
  tests();
  Trajectory data(argv[1]);
  double d = std::stod(argv[3]), radius = std::stod(argv[4]);
  if (!(radius > 0 && d > 0 && std::isfinite(radius + d)))
    return 2;
  std::ifstream input(argv[2], std::ios::binary);
  input.exceptions(std::ios::failbit | std::ios::badbit);
  auto list = cuts(data.mesh);
  array<array<Row, 2>, 19> rows;
  Frame last;
  for (auto &f : data.frames) {
    double t;
    input.read((char *)&t, 8);
    if (t != f.t)
      throw std::runtime_error("time mismatch");
    for (auto &p : f.x) {
      float q[3];
      input.read((char *)q, 12);
      p = {q[0], q[1], q[2]};
      if (!std::isfinite(p.sq()))
        throw std::runtime_error("non-finite");
    }
    if (!last.x.empty())
      for (auto &cut : list)
        rows.at((int)ceil(t))[cut.common - 1].add(cut, last, f, radius, d);
    last = f;
  }
  if (input.peek() != EOF)
    throw std::runtime_error("trailing data");
  std::cout << std::setprecision(12) << "[";
  for (int i = 2; i <= 18; i++) {
    std::cout << "{\"step\":" << i << ",\"radius\":" << radius
              << ",\"corner\":";
    rows[i][0].output();
    std::cout << ",\"hinge\":";
    rows[i][1].output();
    std::cout << "}" << (i == 18 ? "" : ",");
  }
  std::cout << "]\n";
}
