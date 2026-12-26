#pragma once
#include "hinges.h"
#include "mesh_io.h"
#include <set>

namespace body {
using namespace shell;
constexpr double half = .0355;
constexpr double side = 150.;
constexpr double corner = 106.06601717798213;
struct Sheet {
  Mesh mesh;
  Pose rest, seed, x, d;
  int n;
  explicit Sheet(const char *file) {
    std::ifstream in(file, std::ios::binary);
    in.exceptions(std::ios::failbit | std::ios::badbit);
    int cnt[2];
    in.read((char *)cnt, 8);
    if (cnt[0] < 3 || cnt[0] > 50000 || cnt[1] < 1 || cnt[1] > 100000)
      throw std::runtime_error("Invalid dimensions");
    n = cnt[0];
    mesh.faces.resize(cnt[1]);
    in.read((char *)mesh.faces.data(), 12 * cnt[1]);
    for (auto f : mesh.faces)
      for (auto k : f)
        if (k < 0 || k >= n)
          throw std::runtime_error("Invalid index");
    for (auto p : {&rest, &seed, &x, &d}) {
      p->resize(n);
      in.read((char *)p->data(), 24 * n);
      for (auto v : *p)
        if (!std::isfinite(v.sq()))
          throw std::runtime_error("Non-finite node");
    }
    if (in.peek() != EOF)
      throw std::runtime_error("Trailing bytes");
    mesh.initialize();
    validate();
  }
  // A disk of positively oriented triangles. A single one-to-one boundary
  // on the square, with degree one, rules out material overlaps or holes.
  void validate() const {
    if (int(mesh.faces.size()) + n - int(mesh.edges.size()) != 1)
      throw std::runtime_error("Euler characteristic");
    std::map<Edge, int> edges;
    std::set<int> used;
    double area = 0;
    for (auto f : mesh.faces) {
      auto [i, j, k] = f;
      double a = (rest[j] - rest[i]).cross(rest[k] - rest[i]).z;
      if (a < 1e-12)
        throw std::runtime_error("Invalid material triangle");
      area += a * .5;
      for (int k = 0; k < 3; k++) {
        int i = f[k], j = f[(k + 1) % 3];
        used.insert(i);
        if (++edges[{i, j}] != 1)
          throw std::runtime_error("Misoriented edge");
        if (std::abs(rest[i].z) > 1e-9 ||
            std::abs(rest[i].x) + std::abs(rest[i].y) > corner + 1e-8)
          throw std::runtime_error("Outside square");
      }
    }
    if (used.size() != n || std::abs(area - side * side) > 1e-6)
      throw std::runtime_error("Not a whole sheet");
    int rim = 0;
    for (auto [i, j] : mesh.edges)
      if (!edges.count({i, j}) || !edges.count({j, i}))
        rim++;
    for (double a : {-1., 1.})
      for (double b : {-1., 1.}) {
        V norm{a, b, 0}, tangent{-b, a, 0};
        vector<int> ids;
        for (int k = 0; k < n; ++k)
          if (std::abs(rest[k].dot(norm) - corner) < 1e-8)
            ids.push_back(k);
        std::sort(ids.begin(), ids.end(), [&](int i, int j) {
          return rest[i].dot(tangent) < rest[j].dot(tangent);
        });
        if (ids.size() < 2 ||
            std::abs(rest[ids.front()].dot(tangent) + corner) > 1e-8 ||
            std::abs(rest[ids.back()].dot(tangent) - corner) > 1e-8)
          throw std::runtime_error("Missing corner");
        for (int k = 1; k < ids.size(); k++) {
          int i = ids[k - 1], j = ids[k];
          if (!edges.count({i, j}) || edges.count({j, i}) ||
              (rest[j] - rest[i]).dot(tangent) < 1e-8)
            throw std::runtime_error("Non-bijective boundary");
          rim--;
        }
      }
    if (rim)
      throw std::runtime_error("Unexpected rim");
  }
  void write(const char *file) const {
    validate();
    std::ofstream out(file, std::ios::binary);
    out.exceptions(std::ios::failbit | std::ios::badbit);
    int cnt[] = {n, int(mesh.faces.size())};
    out.write((char *)cnt, 8);
    out.write((char *)mesh.faces.data(), 12 * cnt[1]);
    for (auto p : {&rest, &seed, &x, &d})
      out.write((char *)p->data(), 24 * n);
  }
};
// Three tetrahedra per mid-surface triangle. Choose the diagonal from the
// top of the smaller index to the bottom of the larger on every side.
// Both neighboring elements therefore share the *entire* internal face.
struct Boundary {
  Mesh mesh;
  Pose p;
  vector<std::array<int, 4>> tets;
  explicit Boundary(const Sheet &s) {
    int n = s.n;
    p.resize(2 * n);
    for (int i = 0; i < n; i++) {
      p[i] = s.x[i] + s.d[i];
      p[n + i] = s.x[i] - s.d[i];
    }
    std::map<Edge, Edge> rim;
    for (auto f : s.mesh.faces) {
      auto [i, j, k] = f;
      mesh.faces.push_back(f);
      mesh.faces.push_back({k + n, j + n, i + n});
      for (int r = 0; r < 3; r++) {
        int a = f[r], b = f[(r + 1) % 3];
        Edge e{std::min(a, b), std::max(a, b)};
        if (!rim.erase(e))
          rim[e] = {a, b};
      }
      bool odd = ((i > j) + (i > k) + (j > k)) % 2;
      std::sort(f.begin(), f.end());
      auto [a, b, c] = f;
      for (std::array<int, 4> t :
           std::array<std::array<int, 4>, 3>{{{a, b, c, c + n},
                                              {a, b, c + n, b + n},
                                              {a, b + n, c + n, a + n}}}) {
        if (!odd)
          std::swap(t[0], t[1]);
        tets.push_back(t);
      }
    }
    for (auto [_, e] : rim) {
      auto [i, j] = e;
      if (i < j) {
        mesh.faces.push_back({i, j + n, j});
        mesh.faces.push_back({i, i + n, j + n});
      } else {
        mesh.faces.push_back({i, i + n, j});
        mesh.faces.push_back({i + n, j + n, j});
      }
    }
    mesh.initialize();
  }
};
} // namespace body
