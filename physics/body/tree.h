#pragma once
#include "geometry.h"
#include <numeric>
namespace shell {
inline double axis(const V &v, int i) {
  return i == 0 ? v.x : i == 1 ? v.y : v.z;
}
struct Tree {
  struct Node {
    Box bound;
    int left = -1, right = -1, a, b;
  };
  vector<int> ids;
  vector<Box> boxes;
  vector<Node> nodes;
  Tree(vector<Box> items) : boxes(std::move(items)) {
    ids.resize(boxes.size());
    std::iota(ids.begin(), ids.end(), 0);
    nodes.reserve(2 * ids.size());
    build(0, ids.size());
  }
  int build(int min, int max) {
    int ix = nodes.size();
    Node &n = nodes.emplace_back();
    n.bound = boxes[ids[min]];
    n.a = min;
    n.b = max;
    for (int i = min + 1; i < max; i++) {
      auto &b = boxes[ids[i]];
      n.bound.include(b.lo);
      n.bound.include(b.hi);
    }
    if (max - min > 6) {
      V r = n.bound.hi - n.bound.lo;
      int d = r.x > r.y ? 0 : 1;
      if (axis(r, d) < r.z)
        d = 2;
      int m = (min + max) / 2;
      std::nth_element(ids.begin() + min, ids.begin() + m, ids.begin() + max,
                       [&](int i, int j) {
                         return axis(boxes[i].lo + boxes[i].hi, d) <
                                axis(boxes[j].lo + boxes[j].hi, d);
                       });
      n.left = build(min, m);
      n.right = build(m, max);
    }
    return ix;
  }
  template <class F> void visit(Box q, F &fn, int i = 0) const {
    auto &n = nodes[i];
    if (!n.bound.overlaps(q))
      return;
    if (n.left < 0) {
      for (int j = n.a; j < n.b; j++)
        if (boxes[ids[j]].overlaps(q))
          fn(ids[j]);
    } else {
      visit(q, fn, n.left);
      visit(q, fn, n.right);
    }
  }
};
template <class F>
void nearby(const Mesh &m, const Pose &x, const Pose &y, double r, F fn) {
  vector<Box> nv, ef;
  for (int i = 0; i < x.size(); i++) {
    Box b{x[i], x[i]};
    b.include(y[i]);
    nv.push_back(b);
  }
  Tree pts(nv);
  for (auto [i, j, k] : m.faces) {
    Box b = nv[i];
    b.include(x[j]);
    b.include(y[j]);
    b.include(x[k]);
    b.include(y[k]);
    b.pad(r);
    auto proc = [&](int v) {
      if (v != i && v != j && v != k)
        fn(Pair{{v, i, j, k}, 1});
    };
    pts.visit(b, proc);
  }
  for (auto [i, j] : m.edges) {
    Box b = nv[i];
    b.include(x[j]);
    b.include(y[j]);
    ef.push_back(b);
  }
  Tree edges(std::move(ef));
  for (int i = 0; i < m.edges.size(); i++) {
    auto [a, b] = m.edges[i];
    Box q = edges.boxes[i];
    q.pad(r);
    auto proc = [&](int v) {
      auto [c, d] = m.edges[v];
      if (v < i && a != c && b != d && a != d && b != c)
        fn(Pair{{a, b, c, d}, 2});
    };
    edges.visit(q, proc);
  }
}
} // namespace shell
