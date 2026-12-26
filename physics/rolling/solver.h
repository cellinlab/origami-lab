#pragma once
#include "ccd.h"
#include "hinges.h"
#include "mesh_io.h"
#include <Eigen/SparseCholesky>
using namespace shell;
using namespace Eigen;
using Mat = SparseMatrix<double>;
// Gauss-Newton system on world nodes and moving 2D grid nodes.
// f1 and f2 propagate a sample inside an adjacent time interval.
static double component(V v, int i) {
  return i == 0 ? v.x : i == 1 ? v.y : v.z;
}
struct System {
  double f1 = 1, f2 = 1;
  vector<Triplet<double>> t;
  VectorXd rhs;
  int size;
  System(size_t n) : rhs(VectorXd::Zero(3 * n)), size(3 * n) {
    t.reserve(n * 600);
  }
  void eq(const int *ids, int n, const V *g, double der, double k) {
    for (int i = 0; i < n; i++) {
      if (g[i].sq() < 1e-25)
        continue;
      int a = ids[i] * 3;
      for (int r = 0; r < 3; r++) {
        double v = component(g[i], r);
        if (!v)
          continue;
        rhs[a + r] -= v * der * f1;
        for (int j = 0; j < n; j++) {
          int b = ids[j] * 3;
          if (a >= b && g[j].sq() > 1e-25) {
            for (int l = 0; l < 3 && a + r >= b + l; l++)
              t.emplace_back(a + r, b + l, k * v * component(g[j], l) * f2);
          }
        }
      }
    }
  }
  Pose solve(double reg) {
    for (int i = 0; i < size; i++)
      t.emplace_back(i, i, reg);
    Mat mat(size, size);
    mat.setFromTriplets(t.begin(), t.end());
    SimplicialLDLT<Mat> ldlt;
    ldlt.compute(mat);
    if (ldlt.info() != Success)
      throw std::runtime_error("factorization");
    VectorXd x = ldlt.solve(rhs);
    Pose p(size / 3);
    for (int i = 0; i < size / 3; i++)
      p[i] = {x[3 * i], x[3 * i + 1], x[3 * i + 2]};
    return p;
  }
};
struct Solver {
  const Mesh &mesh;
  vector<Metric> elements;
  vector<Pair> pairs;
  vector<Hinge> hinges;
  // Gap here guards the topology of numerical *iterations*. The final
  // trajectory must pass the independent full 0.071 mm sweep.
  double gap = .016, width = .060, spring = 1, track = .000004;
  double reach = 1e6, neck = 1e6;
  Solver(const Mesh &m, const Pose &x) : mesh(m), hinges(hingesOf(m)) {
    // Both orders of each pair of triangles with exactly one common vertex.
    // Nonincident CCD excludes faces that meet only here.
    for (int id = 0; id < (int)x.size(); id++) {
      vector<array<int, 2>> fans;
      for (auto f : mesh.faces)
        for (int k = 0; k < 3; k++)
          if (f[k] == id)
            fans.push_back({f[(k + 1) % 3], f[(k + 2) % 3]});
      for (auto [a, b] : fans)
        for (auto [c, d] : fans)
          if (a != c && a != d && b != c && b != d)
            corners.push_back({id, a, b, c, d});
    }
    for (auto f : mesh.faces)
      elements.emplace_back(f, x);
  }
  vector<array<int, 5>> corners;
  double splitX = 0, tuck = 0;
  bool petal = false, full = false;
  double separation = 0;
  bool beak = false;
  bool protect = false;
  double local = 1.e6, throat = 1e6;
  double core = 0, targetGap = .078;
  Pose rest;
  int count;
  double UV = .000006, POW = 0, clearance = 1.055, tip = 18;
  double temporal = 0;
  double basePOW = 0;
  bool second = false;
  Pose tether;

  double at(int i) { return i < count ? (i == 30 ? track * tip : track) : UV; }

  // The four corners stay at fixed material coordinates. Every other
  // boundary node slides only along its own side of the square.
  V proj(int i, V x) const {
    const auto v = rest[i];
    x.z = 0;
    if (std::max(std::abs(v.x), std::abs(v.y)) > 106)
      return {};
    if (std::abs(v.x) + std::abs(v.y) > 106.065) {
      double sg = v.x * v.y > 0 ? 1 : -1;
      x = {(x.x - sg * x.y) * .5, (x.y - sg * x.x) * .5, 0};
    }
    return x;
  }
  double alpha = 1;
  int idx = 0;
  vector<Pose> neighbors;
  vector<vector<Pair>> motionPairs;
  double inertia = .2;
  double energy(const Pose &x, const Pose &b, System *sys = nullptr) {
    alpha = 1;
    double e = energyCore(x, b, sys);
    Pose y = x;
    for (idx = 0; idx < neighbors.size(); idx++)
      for (double s : {.25, .5, .75}) {
        double k = inertia;
        for (int i = 0; i < x.size(); i++)
          y[i] = x[i] * s + neighbors[idx][i] * (1 - s);
        if (sys) {
          sys->f1 = s * k;
          sys->f2 = s * s * k;
        }
        alpha = s;
        e += k * energyCore(y, b, sys);
      }
    if (sys)
      sys->f1 = sys->f2 = 1;
    alpha = 1;
    return e;
  }
  double energyCore(const Pose &x, const Pose &b, System *sys = nullptr) {
    double E = 0;
    if (alpha == 1)
      for (int i = 0; i < (int)x.size(); i++) {
        V v = x[i] - b[i];
        double k = at(i);
        E += k * .5 * v.sq();
        if (temporal > 0) {
          double kt = temporal;
          V delta = x[i] - tether[i];
          E += .5 * kt * delta.sq();
          if (sys) {
            sys->rhs[3 * i] -= kt * delta.x;
            sys->rhs[3 * i + 1] -= kt * delta.y;
            sys->rhs[3 * i + 2] -= kt * delta.z;
          }
        }
        if (sys) {
          sys->rhs[3 * i] -= k * v.x;
          sys->rhs[3 * i + 1] -= k * v.y;
          sys->rhs[3 * i + 2] -= k * v.z;
        }
      }
    if (alpha == 1 || alpha == .5)
      for (auto &el : elements) {
        // dF = (dX - F dU) U^{-1}. Use current paper coordinates U,
        // and project material corrections onto the allowed subspace.
        Metric uv({el.f[0] + count, el.f[1] + count, el.f[2] + count}, x);
        auto [r, s] = uv.gradient(x);
        double det = uv.w * uv.h / (el.w * el.h);
        if (r.cross(s).z < .1 || det < .05)
          return 1.e80;
        Metric w = uv;
        w.f = el.f;
        auto [u, v] = w.gradient(x);
        if (det < .65) {
          double val = det - .65, k = .06;
          E += .5 * k * val * val;
          if (sys) {
            V j = r * (det / uv.w) - s * (det * uv.skew / uv.h),
              l = s * (det / uv.h);
            V g[3] = {proj(el.f[0], (j + l) * -1), proj(el.f[1], j),
                      proj(el.f[2], l)};
            sys->eq(uv.f.data(), 3, g, k * val, k);
          }
        }
        auto row = [&](V a, V b, double val) {
          double k = (1 + POW * val * val);
          E += .25 * (1 + k) * val * val;
          if (!sys)
            return;
          V j = a * (1 / uv.w) - b * (uv.skew / uv.h), l = b * (1 / uv.h),
            i = (j + l) * -1;
          auto back = [&](int id, V p) {
            return proj(id, r * (-p.dot(u)) - s * p.dot(v));
          };
          V g[6] = {
              i, j, l, back(el.f[0], i), back(el.f[1], j), back(el.f[2], l)};
          int ids[6] = {el.f[0], el.f[1], el.f[2], uv.f[0], uv.f[1], uv.f[2]};
          sys->eq(ids, 6, g, val * k, k);
        };
        row(u, {}, (u.sq() - 1) * .5);
        row({}, v, (v.sq() - 1) * .5);
        row(v * .70710678118655, u * .70710678118655,
            u.dot(v) * .70710678118655);
      }
    // Linearize the separation of the two sides at the same radial
    // station. The optional reach asks the arms to open earlier.
    if (alpha == 1 && clearance > 0)
      for (auto ids : hinges) {
        auto [i, j, k, l] = ids;
        V e = x[j] - x[i];
        double w = e.norm();
        e = e * (1 / w);
        V c = x[k] - x[i], d = x[l] - x[i];
        double u = c.dot(e), v = d.dot(e);
        V a = c - e * u, b = d - e * v;
        if (a.dot(b) <= 0)
          continue;
        double hu = a.norm(), hv = b.norm();
        double run =
            .5 * w * std::min(hu / std::max(u, w - u), hv / std::max(v, w - v));
        double A = run / hu, B = run / hv;
        V diff = a * A - b * B;
        // Inner and outer turns of the two sides of the neck.
        bool near = (i == 80 && j == 82) || (i == 25 && j == 28) ||
                    (i == 40 && j == 44) || (i == 92 && j == 95);
        double val =
            diff.norm() -
            (width + gap) * clearance *
                std::max(1., run / (near ? std::min(neck, reach) : reach));
        if (val >= 0)
          continue;
        E += spring * val * val;
        if (sys) {
          V n = diff.unit();
          V grad[4] = {n * (-A * (1 - u / w) + B * (1 - v / w)),
                       n * (-A * u / w + B * v / w), n * A, n * (-B)};
          sys->eq(ids.data(), 4, grad, 2 * val * spring, 2 * spring);
        }
      }
    // Keep both free edges on their own sides as the tail opens.
    if (alpha == 1 && tuck > 0) {
      for (auto [a, b] :
           std::array<std::array<int, 2>, 2>{{{165, 86}, {34, 130}}}) {
        double val = x[a].z - x[b].z + tuck;
        if (val > 0) {
          int ids[] = {a, b};
          V g[] = {{0, 0, 1}, {0, 0, -1}};
          double wt = .1;
          E += wt * val * val;
          if (sys)
            sys->eq(ids, 2, g, 2 * wt * val, 2 * wt);
        }
      }
    }
    // Two central radii must open consistently in X. Without this
    // branch preference, separate fits can swap them between knots.
    if (alpha == 1 && splitX > 0) {
      int ids[] = {3, 42, 134};
      V u = x[42] - x[3], v = x[134] - x[3];
      double val = v.unit().x - u.unit().x - splitX;
      if (val < 0) {
        double wt = 5;
        E += wt * val * val;
        if (sys) {
          V a = V{-1, 0, 0} * (1 / u.norm()), b = V{1, 0, 0} * (1 / v.norm()),
            g[] = {(a + b) * -1, a, b};
          sys->eq(ids, 3, g, 2 * wt * val, 2 * wt);
        }
      }
    }
    // When two long radial edges trade depth between knots, bias one
    // sideways so that their swept paths can pass around each other.
    // This is a signed direction cosine difference, not a force.
    if (alpha == 1 && separation > 0) {
      int a = beak ? 30 : 10, b = beak ? 33 : 16, c = beak ? 87 : 120;
      V axis = beak ? V{0, 0, 1} : V{1, 0, 0};
      V u = x[b] - x[a], v = x[c] - x[a];
      double val = (v.unit() - u.unit()).dot(axis) - separation;
      if (val < 0) {
        double weight = 60;
        E += .5 * weight * val * val;
        if (sys) {
          V y = (axis - u.unit() * u.unit().dot(axis)) * (-1 / u.norm()),
            z = (axis - v.unit() * v.unit().dot(axis)) * (1 / v.norm());
          int ids[] = {a, b, c};
          V g[] = {(y + z) * -1, y, z};
          sys->eq(ids, 3, g, weight * val, weight);
        }
      }
    }
    if (alpha == 1 && core > 0) {
      // Optional second contact band. Leave room well outside a
      // junction even if the softer inner target cannot be attained.
      for (int hard = 0; hard <= int(protect); ++hard)
        rimEnergy(x, sys, E, hard);
    }
    for (auto pair : alpha == 1 ? pairs : motionPairs[idx]) {
      auto c = closest(gather(x, pair), pair.cut);
      if (c.d2 >= (gap + width) * (gap + width))
        continue;
      double d = sqrt(c.d2), a = d - gap, t = a - width;
      if (a <= 0 && alpha == 1)
        return 1e80;
      E += spring * t * t;
      if (sys) {
        double g = spring * 2 * t, h = spring * 2;
        V grad[4];
        for (int j = 0; j < 4; j++)
          grad[j] = c.diff * (c.w[j] / d);
        sys->eq(pair.ids.data(), 4, grad, g, h);
      }
    }
    return E;
  }
  void rimEnergy(const Pose &x, System *sys, double &E, bool hard) {
    for (auto [id, a, b, c, d] : corners) {
      if (!full && (petal ? id != 42 : (id != 33 && id != 87)))
        continue;
      double radius = (id == 33 || id == 87) ? std::min(throat, core) : core;
      if (id == 33 || id == 87 || id == 0 || id == 3 || id == 42 || id == 134)
        radius = std::min(radius, local);
      if (hard)
        radius = core > 2 ? 8.95 : 2.55;
      if (full &&
          std::max((x[a] - x[id]).sq(), (x[b] - x[id]).sq()) < radius * radius)
        continue;
      // Trim a corner near the vertex: opposite rim vs intact face.
      // Radius is measured on the two bounding rays of the sector.
      // Freeze clip weights per linearization. Ordered pairs cover both
      // rims. This is a fitting penalty, never an acceptance predicate.
      double u = std::min(1., radius / (x[a] - x[id]).norm()),
             v = std::min(1., radius / (x[b] - x[id]).norm());
      V p = x[id] * (1 - u) + x[a] * u, q = x[id] * (1 - v) + x[b] * v;
      V n0 = (x[c] - x[id]).cross(x[d] - x[id]).unit();
      double h0 = (p - x[id]).dot(n0), h1 = (q - x[id]).dot(n0);
      if (full &&
          (std::min(h0, h1) > targetGap || std::max(h0, h1) < -targetGap))
        continue;
      for (int k = 0; k < 5; k++) {
        int h[] = {id, c, d, id};
        bool endpoint = k < 2;
        auto cc = endpoint ? closest({k == 0 ? p : q, x[id], x[c], x[d]}, 1)
                           : closest({p, q, x[h[k - 2]], x[h[k - 1]]}, 2);
        double D = sqrt(cc.d2), delta = D - targetGap;
        if (delta >= 0)
          continue;
        V n = cc.diff.unit();
        double weights[5] = {};
        double A = endpoint ? (k == 0 ? 1 : 0) : cc.w[0];
        double B = endpoint ? (k == 0 ? 0 : 1) : cc.w[1];
        weights[0] = A * (1 - u) + B * (1 - v);
        weights[1] = A * u;
        weights[2] = B * v;
        if (endpoint) {
          weights[0] += cc.w[1];
          weights[3] = cc.w[2];
          weights[4] = cc.w[3];
        } else {
          int o[] = {0, 3, 4, 0};
          weights[o[k - 2]] += cc.w[2];
          weights[o[k - 1]] += cc.w[3];
        }
        E += spring * (hard || !protect ? 1. : .083) * delta * delta;
        if (sys) {
          int ids[] = {id, a, b, c, d};
          V grad[5];
          for (int j = 0; j < 5; j++)
            grad[j] = n * weights[j];
          sys->eq(ids, 5, grad, (hard || !protect ? 2. : .166) * spring * delta,
                  (hard || !protect ? 2. : .166) * spring);
        }
      }
    }
  }
  bool valid(const Pose &x, const Pose &y) {
    for (auto k : pairs) {
      Hit h;
      if (sweep(gather(x, k), gather(y, k), k.cut, gap, h))
        return false;
    }
    for (auto ids : hinges)
      if (!hingeClear(gather(x, {ids, 2}), gather(y, {ids, 2}), 1e-8))
        return false;
    return true;
  }
  Pose step(Pose x, const Pose &b, int steps) {
    double reg = second ? .001 : .0001;
    Pose base;
    for (int iter = 0; iter < steps; iter++) {
      spring = second ? 20. : std::min(20., 2.5 * pow(1.55, iter / 34));
      POW = basePOW * (second ? 1. : sat((double(iter) / steps - .45) * 3));
      if (base.empty() || far(x, base) > .2) {
        Pose tmp(x.begin(), x.begin() + count);
        pairs = mesh.pairs(tmp, tmp, .95);
        base = x;
        motionPairs.clear();
        for (auto &a : neighbors) {
          Pose other(a.begin(), a.begin() + count);
          auto batch = mesh.pairs(tmp, other, .64);
          vector<Pair> filtered;
          for (auto k : batch) {
            Four t = gather(tmp, k), r = gather(other, k);
            if (separated(t, r, k.cut, closest(t, k.cut).diff.unit(),
                          closest(r, k.cut).diff.unit(), .53))
              continue;
            filtered.push_back(k);
          }
          motionPairs.push_back(filtered);
        }
      }
      System sys(x.size());
      double E = energy(x, b, &sys);

      for (int i = 0; i < 2 * count; i++)
        for (int j = 0; j < 3; j++)
          sys.t.emplace_back(3 * i + j, 3 * i + j, at(i) + temporal - track);
      auto change = sys.solve(track + reg);
      for (int i = count; i < 2 * count; i++)
        change[i] = proj(i - count, change[i]);
      double step = 0, g = 0;
      for (int i = 0; i < change.size(); i++) {
        auto d = change[i];
        step = std::max(step, d.norm());
        g += sys.rhs[3 * i] * d.x + sys.rhs[3 * i + 1] * d.y +
             sys.rhs[3 * i + 2] * d.z;
      }
      double alpha = std::min(1., .2 / step);
      Pose y = x;
      for (; alpha > 1.e-10; alpha *= .5) {
        for (int i = 0; i < (int)x.size(); i++)
          y[i] = x[i] + change[i] * alpha;
        double e = energy(y, b);
        if (e < E - .001 * g * alpha && valid(x, y))
          break;
      }
      if (alpha < 1e-10)
        break;
      if (alpha > .5)
        reg = std::max(1.e-8, reg * .55);
      if (alpha < .24)
        reg = std::min(100., reg * 1.7);
      x = y;
    }
    return x;
  }
  double far(const Pose &x, const Pose &y) {
    double v = 0;
    for (int i = 0; i < x.size(); i++)
      v = std::max(v, (x[i] - y[i]).norm());
    return v;
  }
};
#include <atomic>
#include <thread>
struct Path {
  const Trajectory &guide;
  vector<Pose> pos, targets;
  int n;
  Path(const Trajectory &g, const char *raw = nullptr)
      : guide(g), n(g.frames[0].x.size()) {
    if (n != 176 || g.frames.size() != 1205)
      throw std::runtime_error("wrong crane dataset");
    std::ifstream in(raw ? raw : "public/physics/crane-071.bin",
                     std::ios::binary);
    in.exceptions(std::ios::badbit | std::ios::failbit);
    for (auto &f : g.frames) {
      Pose x = f.x;
      auto &rest = g.frames[0].x;
      x.insert(x.end(), rest.begin(), rest.end());
      targets.push_back(x);
      if (raw)
        in.read((char *)x.data(), sizeof(V) * 2 * n);
      else {
        double t;
        in.read((char *)&t, 8);
        if (t != f.t)
          throw std::runtime_error("bad timestamp");
        for (int i = 0; i < n; i++) {
          float a[3];
          in.read((char *)a, 12);
          x[i] = {a[0], a[1], a[2]};
        }
      }
      pos.push_back(x);
    }
  }
  void save(const char *path) {
    std::ofstream out(path, std::ios::binary);
    out.exceptions(std::ios::badbit | std::ios::failbit);
    for (auto &x : pos)
      out.write((char *)x.data(), sizeof(V) * x.size());
  }
};
