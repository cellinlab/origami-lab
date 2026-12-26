#pragma once
#include "geometry.h"
#include <map>
namespace shell {
using Hinge = array<int, 4>;
inline vector<Hinge> hingesOf(const Mesh &mesh) {
  vector<Hinge> hinges;
  std::map<Edge, int> pairs;
  for (auto f : mesh.faces)
    for (int k = 0; k < 3; k++) {
      int a = f[k], b = f[(k + 1) % 3], c = f[(k + 2) % 3];
      if (a > b)
        std::swap(a, b);
      Edge e = {a, b};
      if (pairs.count(e))
        hinges.push_back({a, b, c, pairs.at(e)});
      else
        pairs[e] = c;
    }
  return hinges;
}
// Midpoint section of two triangles with a common edge E. The ordinary
// vertex-face and edge-edge exclusions alone do not resolve that crease.
// Bernstein control values bound every vector polynomial on [0,1].
struct Side {
  V a, b; // opposite vertex relative to first endpoint
  array<V, 3> normal;
  double upper, lower, reach;
  Side(V e, V f, V u, V v)
      : a(u), b(v),
        normal{e.cross(u), (e.cross(v) + f.cross(u)) * .5, f.cross(v)} {
    upper = std::max({normal[0].norm(), normal[1].norm(), normal[2].norm()});
    auto dir = normal[0].unit();
    lower =
        std::min({normal[0].dot(dir), normal[1].dot(dir), normal[2].dot(dir)});
    auto high = [&](V r, V s) {
      return std::max({e.dot(r), .5 * (e.dot(s) + f.dot(r)), f.dot(s)});
    };
    reach = std::max(high(u, v), high(e - u, f - v));
  }
};
// The two outgoing rays enclose angle alpha. For an obtuse opening,
// R_max = run*tan(alpha/2) >= run. Otherwise tan(alpha/2) >= sin(alpha)/2.
// run = |E| |E x A| / (2 max(E.A,E.(E-A))) for each triangle.
// sin(alpha) = |E| |(E x A).B| / (|E x A| |E x B|).
inline bool hingeClear(const Four &p, const Four &q, double thickness,
                       int depth = 0) {
  V e = p[1] - p[0], f = q[1] - q[0];
  Side A(e, f, p[2] - p[0], q[2] - q[0]), B(e, f, p[3] - p[0], q[3] - q[0]);
  const auto &n = A.normal;
  const auto &m = B.normal;
  double edge2 = std::min({e.sq(), e.dot(f), f.sq()});
  if (edge2 > 0 && A.lower > 0 && B.lower > 0) {
    bool obtuse = true;
    for (auto x : n)
      for (auto y : m)
        if (x.dot(y) >= -1e-12)
          obtuse = false;
    if (obtuse && sqrt(edge2) * std::min(A.lower / A.reach, B.lower / B.reach) >
                      thickness)
      return true;
    array<double, 4> triple = {
        n[0].dot(B.a), (n[0].dot(B.b) + 2 * n[1].dot(B.a)) / 3,
        (2 * n[1].dot(B.b) + n[2].dot(B.a)) / 3, n[2].dot(B.b)};
    auto range = std::minmax_element(triple.begin(), triple.end());
    double vol = std::max(*range.first, -*range.second);
    if (edge2 * vol >
        2 * thickness * std::max(A.reach * B.upper, B.reach * A.upper))
      return true;
  }
  if (depth >= 16)
    return false;
  Four mid;
  for (int i = 0; i < 4; i++)
    mid[i] = (p[i] + q[i]) * .5;
  return hingeClear(p, mid, thickness, depth + 1) &&
         hingeClear(mid, q, thickness, depth + 1);
}
} // namespace shell
