#include "body/body.h"
#include <fstream>
using namespace shell;
using namespace std;
using body::half;

struct Term {
  int i;
  double g;
};
struct Constraint {
  V n;
  double h;
};
// Project the unconstrained minimum onto the incident half-spaces.
// In R^3 the active set has rank at most three. Keep the incumbent
// when the intersection is numerically singular.
V closest(const vector<Constraint> &C, V x, V goal) {
  auto test = [&](V v) {
    if ((v - goal).sq() >= (x - goal).sq())
      return;
    for (auto &[n, h] : C)
      if (v.dot(n) < h - 1e-9)
        return;
    x = v;
  };
  test(goal);
  if ((goal - x).sq() < 1e-18)
    return x;
  for (int i = 0; i < C.size(); i++) {
    auto [a, A] = C[i];
    test(goal + a * (A - goal.dot(a)));
    for (int j = 0; j < i; j++) {
      auto [b, B] = C[j];
      V u = a.cross(b);
      if (u.sq() < 1e-15)
        continue;
      V on = (b.cross(u) * A + u.cross(a) * B) * (1 / u.sq());
      test(on + u * (goal.dot(u) / u.sq()));
      for (int k = 0; k < j; k++) {
        auto [c, H] = C[k];
        double det = u.dot(c);
        if (fabs(det) > 1e-12)
          test(on + u * ((H - on.dot(c)) / det));
      }
    }
  }
  return x;
}
int main(int argc, char **argv) {
  if (argc < 2)
    return 1;
  constexpr double strength = .26, tether = .06, anchor = .3, eta = .87;
  constexpr int count = 9;
  vector<Tri> f;
  vector<vector<Term>> connections;
  vector<double> weight, wp, areas;
  vector<vector<Constraint>> C;
  for (int frame = 1; frame < argc; frame++) {
    body::Sheet source(argv[frame]);
    auto &x = source.x;
    auto &d = source.d;
    int n = source.n;
    if (frame == 1) {
      auto &u = source.rest;
      f = source.mesh.faces;
      connections.resize(n);
      C.resize(n);
      weight.resize(n);
      wp.resize(n);
      for (auto t : f) {
        sort(t.begin(), t.end());
        V a = u[t[1]] - u[t[0]], b = u[t[2]] - u[t[0]];
        double r = a.cross(b).z;
        V du{b.y / r, -b.x / r, 0}, dv{-a.y / r, a.x / r, 0},
            g[3] = {(du + dv) * (-1), du, dv};
        for (auto &i : g)
          i = i * half;
        // The two outer tetrahedra use g. Switching the sign of one
        // offset on the middle tetrahedron changes its gradient stencil.
        V mid[3] = {g[0], g[2] - g[0], g[2] * (-1)};
        double area = pow(fabs(r), .35);
        areas.push_back(area);
        for (int i = 0; i < 3; i++) {
          auto id = t[i];
          double w = strength * area;
          wp[id] += area;
          weight[id] += w * (2 * g[i].sq() + mid[i].sq());
          for (int j = 0; j < 3; j++)
            if (j != i)
              connections[id].push_back(
                  {t[j], w * (-2 * g[i].dot(g[j]) - mid[i].dot(mid[j]))});
        }
      }
    } else if (source.mesh.faces != f || n != int(C.size()))
      throw runtime_error("Topology changed");
    for (auto &v : d)
      v = v * (1 / half);
    for (auto &v : C)
      v.clear();
    int face = 0;
    Pose target(n);
    for (auto t : f) {
      V normal = (x[t[1]] - x[t[0]]).cross(x[t[2]] - x[t[0]]).unit();
      for (auto i : t) {
        C[i].push_back({normal, 1.0004});
        target[i] += normal * areas[face];
      }
      face++;
    }
    // Gauss-Seidel on normalized directors. Each diagonal block
    // is a scalar times the identity, hence Euclidean projection.
    Pose z = d;
    for (int t = 0; t < count; t++) {
      for (int k = 0; k < n; k++) {
        int i = (t % 2 == 0 ? k : n - 1 - k);
        V goal = d[i] * (tether * wp[i] + anchor * weight[i]) + target[i] * eta;
        for (auto [j, g] : connections[i])
          goal += (z[j] - d[j] * anchor) * g;
        goal = goal * (1. / ((1 + tether) * wp[i] + weight[i]));
        V y = closest(C[i], z[i], goal);
        z[i] = y;
      }
    }
    if (fwrite(z.data(), sizeof(V), n, stdout) != size_t(n))
      return 1;
  }
}
