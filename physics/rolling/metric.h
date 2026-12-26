#pragma once
// Continuous principal stretches for a moving triangulation of the paper.
// For each direction h, the squared stretch is |X h|^2 / |U h|^2 where
// X and U are world and paper edge matrices. Both are affine in time.
// Compare the three paired symmetric Bernstein matrices on each subspan.
#include "../mesh_io.h"
#include <iomanip>
#include <iostream>
using namespace shell;
namespace {
using Basis = array<V, 2>;
struct Sym {
  double a, b, c;
  double det() const { return a * c - b * b; }
};
Sym gram(const Basis &x, const Basis &y) {
  return {x[0].dot(y[0]), .5 * (x[0].dot(y[1]) + x[1].dot(y[0])),
          x[1].dot(y[1])};
}
struct Bounds {
  double lower = 1, upper = 1;
  bool add(Sym x, Sym u) {
    if (u.a <= 0 || u.det() <= 1e-12)
      return false;
    // Whiten the denominator with a Cholesky factor.
    double s = u.b / u.a, k = u.det() / u.a;
    double a = x.a / u.a, c = (x.c - s * (2 * x.b - s * x.a)) / k;
    double b = (x.b - s * x.a) / sqrt(u.a * k);
    double mid = (a + c) * .5, rad = std::hypot((a - c) * .5, b);
    if (!std::isfinite(mid + rad))
      throw std::runtime_error("nonfinite stretch");
    lower = std::min(lower, mid - rad);
    upper = std::max(upper, mid + rad);
    return true;
  }
};
struct State {
  Basis x, u;
  State(const Pose &world, const Pose &flat, Tri ids) {
    for (int i = 0; i < 2; i++) {
      x[i] = world[ids[i + 1]] - world[ids[0]];
      u[i] = flat[ids[i + 1]] - flat[ids[0]];
    }
  }
  State(const State &a, const State &b) {
    for (int i = 0; i < 2; i++) {
      x[i] = (a.x[i] + b.x[i]) * .5;
      u[i] = (a.u[i] + b.u[i]) * .5;
    }
  }
  double area(const State &b) const {
    return (u[0].cross(b.u[1]).z + b.u[0].cross(u[1]).z) * .5;
  }
};
struct Stats {
  double extension = 0, compression = 0, minArea = 1e9, slide = 0, jump = 0,
         peak = -1, time = 0;
  int face = -1;
  void sample(const State &q, double t, int id) {
    Bounds r;
    if (!r.add(gram(q.x, q.x), gram(q.u, q.u)))
      throw std::runtime_error("singular triangle");
    double s = std::max(sqrt(r.upper) - 1, 1 - sqrt(std::max(0., r.lower)));
    if (s > peak) {
      peak = s;
      face = id;
      time = t;
    }
  }
  void visit(const State &a, const State &b, int depth = 0) {
    double area = std::min({a.area(a), a.area(b), b.area(b)}) * .5;
    Bounds r;
    if (!r.add(gram(a.x, a.x), gram(a.u, a.u)) ||
        !r.add(gram(b.x, b.x), gram(b.u, b.u)))
      throw std::runtime_error("singular endpoint");
    double lo = r.lower, hi = r.upper;
    bool ok = r.add(gram(a.x, b.x), gram(a.u, b.u));
    if (!ok || area <= 1e-7 || lo - r.lower > 1e-5 || r.upper - hi > 1e-5) {
      if (depth >= 18)
        throw std::runtime_error("unresolved paper metric or orientation");
      State m(a, b);
      visit(a, m, depth + 1);
      visit(m, b, depth + 1);
      return;
    }
    minArea = std::min(minArea, area);
    extension = std::max(extension, sqrt(r.upper) - 1);
    compression = std::max(compression, 1 - sqrt(std::max(0., r.lower)));
  }
};
void verifyBoundary(const Mesh &mesh, const Pose &rest, const Pose &paper) {
  // Spacing along a side varies affinely, so the order at the two
  // endpoints of an interval also certifies its interior.
  constexpr double R = 150. / 1.4142135623730950488;
  for (double x : {-1., 1.})
    for (double y : {-1., 1.}) {
      V axis{x, y, 0}, tangent{-y, x, 0};
      vector<int> ids;
      for (int k = 0; k < (int)rest.size(); ++k)
        if (std::abs(rest[k].dot(axis) - R) < 1e-8)
          ids.push_back(k);
      std::sort(ids.begin(), ids.end(), [&](int i, int j) {
        return rest[i].dot(tangent) < rest[j].dot(tangent);
      });
      if (ids.size() < 2)
        throw std::runtime_error("missing side");
      for (int k = 1; k < (int)ids.size(); ++k) {
        int i = ids[k - 1], j = ids[k];
        if ((paper[j] - paper[i]).dot(tangent) < 1e-8 ||
            !std::binary_search(mesh.edges.begin(), mesh.edges.end(),
                                Edge{std::min(i, j), std::max(i, j)}))
          throw std::runtime_error("folded boundary");
      }
    }
}
void verifySquare(const Pose &u, const Pose &rest) {
  // Every original boundary edge stays on its own side. Strictly positive
  // triangle orientations plus this degree-one boundary imply a bijection.
  constexpr double R = 150. / 1.4142135623730950488;
  for (int i = 0; i < (int)u.size(); i++) {
    if (!std::isfinite(u[i].sq()) || u[i].z != 0)
      throw std::runtime_error("paper point");
    for (double x : {-1., 1.})
      for (double y : {-1., 1.}) {
        V axis{x, y, 0};
        bool on = std::abs(rest[i].dot(axis) - R) < 1e-8;
        double inside = R - u[i].dot(axis);
        if (on ? std::abs(inside) > 1e-8 : inside < 1e-8)
          throw std::runtime_error("off square");
      }
  }
}
} // namespace
