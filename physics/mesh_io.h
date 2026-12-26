#pragma once
#include "geometry.h"
#include <fstream>
#include <map>
namespace shell {
struct Frame {
  double t;
  Pose x;
};
struct Trajectory {
  Mesh mesh;
  vector<Frame> frames;
  explicit Trajectory(const char *path) {
    std::ifstream in(path, std::ios::binary);
    in.exceptions(std::ios::badbit | std::ios::failbit);
    int count[3];
    in.read((char *)count, sizeof(count));
    auto [nv, nf, nt] = count;
    if (nv < 3 || nv > 50000 || nf < 1 || nf > 100000 || nt < 2 || nt > 100000)
      throw std::runtime_error("input dimensions");
    mesh.faces.resize(nf);
    in.read((char *)mesh.faces.data(), sizeof(Tri) * nf);
    for (auto f : mesh.faces)
      for (auto id : f)
        if (id < 0 || id >= nv)
          throw std::runtime_error("index");
    mesh.initialize();
    for (int j = 0; j < nt; j++) {
      Frame f{0, Pose(nv)};
      in.read((char *)&f.t, 8);
      in.read((char *)f.x.data(), sizeof(V) * nv);
      if (!std::isfinite(f.t) || (!frames.empty() && f.t <= frames.back().t))
        throw std::runtime_error("time");
      for (auto p : f.x)
        if (!std::isfinite(p.sq()))
          throw std::runtime_error("bad coordinates");
      frames.push_back(std::move(f));
    }
  }
};
struct Metric {
  Tri f;
  double w, h, skew;
  Metric(Tri face, const Pose &p) : f(face) {
    auto [i, j, k] = f;
    V u = p[j] - p[i], v = p[k] - p[i];
    w = u.norm();
    skew = u.dot(v) / u.sq();
    h = (v - u * skew).norm();
  }
  array<V, 2> gradient(const Pose &p) const {
    auto [i, j, k] = f;
    V u = p[j] - p[i], v = p[k] - p[i];
    return {u * (1 / w), (v - u * skew) * (1 / h)};
  }
  double strain(const Pose &p) const {
    auto [u, v] = gradient(p);
    double a = u.sq(), c = v.sq(), b = u.dot(v);
    double mid = (a + c) / 2, rad = std::hypot((a - c) / 2, b);
    return std::max(sqrt(mid + rad) - 1, 1 - sqrt(std::max(0., mid - rad)));
  }
};
} // namespace shell
