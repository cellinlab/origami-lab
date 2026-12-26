#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>
namespace shell {
using std::array;
using std::vector;
struct V {
  double x = 0, y = 0, z = 0;
  V operator+(V b) const { return {x + b.x, y + b.y, z + b.z}; }
  V operator-(V b) const { return {x - b.x, y - b.y, z - b.z}; }
  V operator*(double w) const { return {x * w, y * w, z * w}; }
  V &operator+=(V b) { return *this = *this + b; }
  V &operator-=(V b) { return *this = *this - b; }
  double dot(V b) const { return x * b.x + y * b.y + z * b.z; }
  V cross(V b) const {
    return {y * b.z - z * b.y, z * b.x - x * b.z, x * b.y - y * b.x};
  }
  double sq() const { return dot(*this); }
  double norm() const { return sqrt(sq()); }
  V unit() const { return (*this) * (1 / norm()); }
};
using Pose = vector<V>;
using Tri = array<int, 3>;
using Edge = array<int, 2>;
struct Pair {
  // ids split into 1+3 for vertex-face or 2+2 for edge-edge.
  array<int, 4> ids;
  int cut;
};
using Four = array<V, 4>;
inline Four gather(const Pose &p, const Pair &k) {
  return {p[k.ids[0]], p[k.ids[1]], p[k.ids[2]], p[k.ids[3]]};
}
struct Box {
  V lo, hi;
  void include(V a) {
    lo = {std::min(lo.x, a.x), std::min(lo.y, a.y), std::min(lo.z, a.z)};
    hi = {std::max(hi.x, a.x), std::max(hi.y, a.y), std::max(hi.z, a.z)};
  }
  void pad(double d) {
    lo -= V{d, d, d};
    hi += V{d, d, d};
  }
  bool overlaps(const Box &b) const {
    return lo.x <= b.hi.x && hi.x >= b.lo.x && lo.y <= b.hi.y &&
           hi.y >= b.lo.y && lo.z <= b.hi.z && hi.z >= b.lo.z;
  }
};
struct Mesh {
  vector<Tri> faces;
  vector<Edge> edges;
  void initialize() {
    edges.clear();
    for (auto f : faces)
      for (int j = 0; j < 3; j++) {
        int a = f[j], b = f[(j + 1) % 3];
        edges.push_back({std::min(a, b), std::max(a, b)});
      }
    std::sort(edges.begin(), edges.end());
    edges.erase(std::unique(edges.begin(), edges.end()), edges.end());
  }
  vector<Pair> pairs(const Pose &p, const Pose &q, double pad) const {
    vector<Pair> result;
    vector<Box> nodes(p.size()), line(edges.size());
    for (int a = 0; a < (int)p.size(); a++) {
      nodes[a] = {p[a], p[a]};
      nodes[a].include(q[a]);
    }
    for (auto [i, j, k] : faces) {
      auto f = nodes[i];
      for (int a : {j, k}) {
        f.include(p[a]);
        f.include(q[a]);
      }
      f.pad(pad);
      for (int a = 0; a < (int)p.size(); a++)
        if (f.overlaps(nodes[a]) && a != i && a != j && a != k)
          result.push_back({{a, i, j, k}, 1});
    }
    for (int u = 0; u < (int)edges.size(); u++) {
      auto [i, j] = edges[u];
      auto f = nodes[i];
      f.include(p[j]);
      f.include(q[j]);
      line[u] = f;
      f.pad(pad);
      for (int v = 0; v < u; v++)
        if (f.overlaps(line[v])) {
          auto [a, b] = edges[v];
          if (a != i && a != j && b != i && b != j)
            result.push_back({{i, j, a, b}, 2});
        }
    }
    return result;
  }
};
using Weights = array<double, 4>;
struct Closest {
  Weights w = {};
  V diff;
  double d2 = std::numeric_limits<double>::infinity();
  void tryPoint(V v, Weights a) {
    double d = v.sq();
    if (d < d2) {
      d2 = d;
      diff = v;
      w = a;
    }
  }
};
inline double sat(double f) { return std::clamp(f, 0., 1.); }
inline Closest closest(const Four &p, int split) {
  Closest out;
  const auto &[a, b, c, d] = p;
  // Interior projection, plus boundary features. Never divide by a small
  // determinant to handle parallel segments; endpoints always participate.
  if (split == 1) {
    V u = c - b, v = d - b, r = a - b, n = u.cross(v);
    double det = n.sq();
    if (det > 0) {
      double x = r.cross(v).dot(n) / det, y = u.cross(r).dot(n) / det;
      if (x >= 0 && y >= 0 && x + y <= 1) {
        out.tryPoint(r - u * x - v * y, {1, x + y - 1, -x, -y});
        return out;
      }
    }
    for (int i = 1; i <= 3; i++) {
      int j = 1 + i % 3;
      V e = p[j] - p[i], z = a - p[i];
      double t = e.sq() ? sat(e.dot(z) / e.sq()) : 0;
      Weights w = {1, 0, 0, 0};
      w[i] = t - 1;
      w[j] = -t;
      out.tryPoint(z - e * t, w);
    }
  } else {
    V u = b - a, v = d - c, r = c - a, n = u.cross(v);
    double det = n.sq();
    if (det > 0) {
      double x = r.cross(v).dot(n) / det, y = r.cross(u).dot(n) / det;
      if (x >= 0 && x <= 1 && y >= 0 && y <= 1)
        out.tryPoint(u * x - r - v * y, {1 - x, x, y - 1, -y});
    }
    for (int i = 0; i < 2; i++) {
      double t = v.sq() ? sat(v.dot(p[i] - c) / v.sq()) : 0;
      out.tryPoint(p[i] - c - v * t, {1. - i, i * 1., t - 1, -t});
      t = u.sq() ? sat(u.dot(p[2 + i] - a) / u.sq()) : 0;
      out.tryPoint(a - p[2 + i] + u * t, {1 - t, t, i - 1., -i * 1.});
    }
  }
  return out;
}
} // namespace shell
