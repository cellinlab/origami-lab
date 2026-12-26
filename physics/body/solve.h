#pragma once
// Geometric optimization. All pass weights are numerical penalties,
// without units of physical stiffness, damping, pressure, or force.
#include "body.h"
#include "rolling/solver.h"
#include "tree.h"
#include <Eigen/SVD>
#include <iomanip>
#include <iostream>
using namespace shell;

// Each pass has its own reference mesh. The immutable seed keeps the
// reconstruction on the selected branch of the fold. No forces are inferred.
struct Grid : body::Sheet {
  vector<Hinge> bends;
  vector<Metric> metrics;
  vector<double> weights;
  Grid(const char *file) : body::Sheet(file), bends(hingesOf(mesh)) {
    for (auto f : mesh.faces) {
      auto &el = metrics.emplace_back(f, rest);
      weights.push_back(std::clamp(el.w * el.h * .5, .08, 5.));
    }
  }
};

struct Fit {
  // Soft linear targets in world space. A pair of barycentric
  // marks needs up to six vertices. Blank mask keeps the ordinary solve.
  struct Action {
    int ids[6];
    double w[6];
    V target;
    double gain;
  };
  vector<Action> actions;
  std::vector<int> mask;
  bool freeNode(int k) const { return mask.empty() || mask[k % g.n]; }
  bool active(auto f) const {
    for (auto i : f)
      if (freeNode(i))
        return true;
    return false;
  }
  // The short specimen solve retains its original settings. Larger moves
  // may also limit the local change in gradient at each iteration.
  struct Drive {
    double control = .08, tether = .0002, damp = .025, reg = .0001,
           maxStep = .037;
    double gain = 1;
    int tip = -1;
    bool adaptive = false, corners = false;
    double weight(int i) const {
      if (i >= 176)
        return tether;
      bool priority =
          corners ? (i == 10 || i == 126 || i == 30 || i == 64) : i == tip;
      return priority ? control * gain : control;
    }
  } drive;
  bool sliding = false, solid = false, project = false, local = false;
  double smallArea = .68, bigArea = 1.65, areaWeight = .035, areaFloor = .075;
  double lengthWeight = 2, upperWeight = .03, gaugeGoal = 1.08, jacobian = .36,
         volumeWeight = .07, lengthSpring = .000004;

  Grid &g;
  double boundWeight = 0, midLimit = .014;
  double shear = 0;
  double bulk = 0, lower = .4, upper = 1.85;
  double flex = 0, limit = .5;
  double reach = 1.28, stiff = .002, target = .97;
  double power = 0, fan = 0, cone = .85;
  double bend = .00002, cap = .0002, stretch = 1, contact = 1, lim = 1.05,
         track = .00002, catchGap = .082;

  vector<Pair> pairs;
  Pose base, origin;
  struct Info {
    double jac = 1, projected = 1, strain = 0, angle = 0, maxSlope = 0,
           bending = 0, contacts = 0, metric = 0, tether = 0;
    int hi = -1, fi = -1, over = 0;
  } s;
  vector<vector<int>> stars;
  Fit(Grid &g) : g(g), stars(g.n) {
    for (int k = 0; k < g.mesh.faces.size(); k++)
      for (auto i : g.mesh.faces[k])
        stars[i].push_back(k);
  }
  struct Rigid {
    int ids[8];
    V r[8];
    double gap;
  };
  vector<Rigid> anchors;
  // Freeze local supporting planes during a line search. Recompute
  // possible contacts as both skins grow out of the mid-plane. This sweep
  // is a search heuristic. Only audit.cpp checks the final motion.
  void prepare(const Pose &x) {
    anchors.clear();
    for (auto &k : pairs) {
      auto a = gather(x, k);
      auto res = closest(a, k.cut);
      if (res.d2 > .19 * .19)
        continue;
      Four shift;
      for (int j = 0; j < 4; j++)
        shift[j] = x[2 * g.n + k.ids[j]];
      auto record = [&](Closest cc, V n, int l, int r, double gap) {
        V u;
        for (int j = 0; j < 4; j++)
          u += x[g.n + k.ids[j]] * cc.w[j];
        if (l || r) {
          if (local)
            gap = std::min(gap, .18 * u.norm());
          else if (u.sq() < .07 * .07)
            return;
        }
        Rigid p;
        p.gap = (l || r) ? gap : std::min(gap, .78 * u.norm());
        double test = 0;
        for (int j = 0; j < 4; j++) {
          p.ids[j] = k.ids[j];
          p.r[j] = n * cc.w[j];
          p.ids[4 + j] = 2 * g.n + k.ids[j];
          p.r[j + 4] = p.r[j] * (j < k.cut ? l : r);
          test += p.r[j].dot(a[j]) + p.r[j + 4].dot(shift[j]);
        }
        if (test < p.gap + .009)
          anchors.push_back(p);
      };
      auto m = res.diff.unit();
      record(res, m, 0, 0, catchGap);
      for (int l : {-1, 1})
        for (int r : {-1, 1}) {
          Four t;
          double mn = 1.e10, mx = -1.e10;
          for (int i = 0; i < 4; i++) {
            t[i] = a[i] + shift[i] * (i < k.cut ? l : r);
            if (i < k.cut)
              mn = std::min(mn, t[i].dot(m));
            else
              mx = std::max(mx, t[i].dot(m));
          }
          if (mn > mx + .008)
            continue;
          auto fin = closest(t, k.cut);
          if (fin.diff.dot(m) > 0 && fin.d2 > .008 * .008)
            continue;
          if (fin.diff.dot(m) > 0 && fin.d2 > 1e-16) {
            record(fin, fin.diff.unit(), l, r, .004);
            continue;
          }
          Hit hit;
          if (!sweep(a, t, k.cut, 1.e-5, hit))
            continue;
          auto y = hit.before;
          record(y, y.diff.unit(), l, r, .004);
        }
    }
  }
  void broad(const Pose &x) {
    pairs.clear();
    Pose mid(x.begin(), x.begin() + g.n);
    nearby(g.mesh, mid, mid, .215, [&](auto pair) {
      if (active(pair.ids) &&
          closest(gather(x, pair), pair.cut).d2 < .215 * .215)
        pairs.push_back(pair);
    });
    base = x;
  }
  // Optimize the flat map while shaping the static pose. The moving pass
  // has fixed material points, so all of its UV derivatives must be zero.
  V proj(int i, V x) const {
    if (!origin.empty())
      return {};
    const auto v = g.rest[i];
    x.z = 0;
    if (std::max(std::abs(v.x), std::abs(v.y)) > 106.066)
      return {};
    if (std::abs(v.x) + std::abs(v.y) > 106.06601717) {
      double sg = v.x * v.y > 0 ? 1 : -1;
      x = {(x.x - sg * x.y) * .5, (x.y - sg * x.x) * .5, 0};
    }
    return x;
  }
  double energy(const Pose &x, System *sys = nullptr) {
    s = {};
    for (const auto &a : actions) {
      auto r = a.target * -1;
      for (int l = 0; l < 6; l++)
        r += x[a.ids[l]] * a.w[l];
      s.tether += .5 * a.gain * r.sq();
      if (sys)
        for (V v : {V{1, 0, 0}, V{0, 1, 0}, V{0, 0, 1}}) {
          V grad[6];
          for (int l = 0; l < 6; l++)
            grad[l] = v * a.w[l];
          sys->eq(a.ids, 6, grad, a.gain * v.dot(r), a.gain);
        }
    }
    for (int i = 0; i < 2 * g.n; i++) {
      const double track = origin.empty() ? this->track : drive.weight(i);
      auto d =
          i < g.n ? x[i] - g.seed[i] : proj(i - g.n, x[i] - g.rest[i - g.n]);
      s.tether += .5 * track * d.sq();
      if (sys && (sliding || i < g.n))
        for (int j = 0; j < 3; j++) {
          sys->rhs[3 * i + j] -= track * component(d, j);
          if (!origin.empty())
            sys->t.emplace_back(3 * i + j, 3 * i + j, track - this->track);
        }
    }
    int id = -1;
    for (auto &el : g.metrics) {
      id++;
      if (!active(el.f))
        continue;
      Metric uv({el.f[0] + g.n, el.f[1] + g.n, el.f[2] + g.n}, x);
      auto [r, t] = uv.gradient(x);
      double det = uv.w * uv.h / (el.w * el.h);
      if (r.cross(t).z < .1 || det < areaFloor)
        return 1.e80;
      Metric m = uv;
      m.f = el.f;
      auto [a, b] = m.gradient(x);
      if (det < smallArea || det > bigArea) {
        double val = det - std::clamp(det, smallArea, bigArea), k = areaWeight;
        s.metric += .5 * k * val * val;
        if (sys) {
          V j = r * (det / uv.w) - t * (det * uv.skew / uv.h),
            l = t * (det / uv.h);
          V grad[3] = {proj(el.f[0], (j + l) * -1), proj(el.f[1], j),
                       proj(el.f[2], l)};
          sys->eq(uv.f.data(), 3, grad, k * val, k);
        }
      }
      // The derivative of the half-offset bounds extra strain in both skins.
      if (flex > 0) {
        Metric dm = uv;
        for (auto &i : dm.f)
          i += g.n;
        auto [A, B] = dm.gradient(x);
        const double rate = sqrt(A.sq() + B.sq());
        s.maxSlope = std::max(s.maxSlope, rate);
        if (rate > limit) {
          const double val = rate - limit;
          s.bending += .5 * flex * val * val;
          if (sys) {
            V j = A * (1 / m.w) - B * (m.skew / m.h), k = B * (1 / m.h);
            j = j * (1. / rate);
            k = k * (1. / rate);
            V i = (j + k) * -1;
            auto back = [&](int id, V p) {
              return proj(id, r * (-p.dot(A)) - t * p.dot(B));
            };
            V grad[] = {
                i, j, k, back(m.f[0], i), back(m.f[1], j), back(m.f[2], k)};
            int ids[] = {dm.f[0], dm.f[1], dm.f[2], uv.f[0], uv.f[1], uv.f[2]};
            sys->eq(ids, 6, grad, flex * val, flex);
          }
        }
      }
      // Bound changes to the material and world gradients. A thin
      // triangle can otherwise collapse inside a linear time interval.
      if (bulk > 0 || !origin.empty()) {
        for (int offset : {0, g.n, 2 * g.n}) {
          Metric fixed = el;
          for (auto &id : fixed.f)
            id += offset;
          auto [u, v] = fixed.gradient(x);
          auto [a0, b0] = fixed.gradient(origin.empty() ? x : origin);
          V A = u - a0, B = v - b0;
          double limit = offset == 0 ? .12 : (offset == g.n ? .09 : .075);
          double mag = sqrt(A.sq() + B.sq());
          // Regularize the update in gradient space even before the hinge cost
          // becomes active.
          if (sys) {
            double w = origin.empty() ? .006 : drive.damp;
            for (int ii = 0; ii < 3; ii++) {
              if (ii == 2 && offset == g.n)
                continue;
              V axis{};
              if (ii == 0)
                axis.x = 1;
              if (ii == 1)
                axis.y = 1;
              if (ii == 2)
                axis.z = 1;
              for (V dir : {V{1, 0, 0}, V{0, 1, 0}}) {
                V j = axis * (dir.x / el.w - dir.y * el.skew / el.h),
                  k = axis * (dir.y / el.h);
                V grad[] = {(j + k) * -1, j, k};
                if (offset == g.n)
                  for (int q = 0; q < 3; q++)
                    grad[q] = proj(el.f[q], grad[q]);
                sys->eq(fixed.f.data(), 3, grad, 0., w);
              }
            }
          }
          if (mag < limit)
            continue;
          double w = 4., val = mag - limit;
          s.metric += w * .5 * val * val;
          if (!sys)
            continue;
          V j = (A * (1 / el.w) - B * (el.skew / el.h)) * (1. / mag),
            k = B * (1. / (el.h * mag));
          V grad[] = {(j + k) * -1, j, k};
          if (offset == g.n)
            for (int q = 0; q < 3; q++)
              grad[q] = proj(el.f[q], grad[q]);
          sys->eq(fixed.f.data(), 3, grad, w * val, w);
        }
      }
      const double w = stretch * g.weights[id];
      auto row = [&](V u, V v, double val) {
        double stiff = w * (1 + power * val * val);
        s.metric += .25 * (w + stiff) * val * val;
        if (!sys)
          return;
        V j = u * (1 / m.w) - v * (m.skew / m.h), k = v * (1 / m.h);
        V first = (j + k) * -1;
        auto back = [&](int id, V p) {
          return proj(id, r * (-p.dot(a)) - t * p.dot(b));
        };
        V grad[] = {first,          j, k, back(m.f[0], first), back(m.f[1], j),
                    back(m.f[2], k)};
        int ids[] = {m.f[0], m.f[1], m.f[2], uv.f[0], uv.f[1], uv.f[2]};
        sys->eq(ids, sliding ? 6 : 3, grad, stiff * val, stiff);
      };
      row(a, {}, (a.sq() - 1) * .5);
      row({}, b, (b.sq() - 1) * .5);
      row(b * .70710678118655, a * .70710678118655, a.dot(b) * .70710678118655);
      // The two principal stretches of the material plane. Only the
      // fixed-material local solve uses this extra penalty. Passing this
      // filter still requires a separate check of all time intervals.
      if (boundWeight > 0) {
        if (origin.empty())
          throw std::logic_error("requires fixed material");
        const double phi = .5 * atan2(2 * a.dot(b), a.sq() - b.sq());
        double C = cos(phi), S = sin(phi);
        for (int z = 0; z < 2; z++) {
          double h = z ? -S : C, l = z ? C : S;
          V p = a * h + b * l;
          double len = p.norm();
          double err = len - std::clamp(len, 1 - midLimit, 1 + midLimit);
          if (err == 0.)
            continue;
          s.metric += .5 * boundWeight * err * err;
          if (!sys)
            continue;
          V j = p * ((h / m.w - l * m.skew / m.h) / len),
            k = p * ((l / m.h) / len);
          V grad[] = {(j + k) * -1, j, k};
          sys->eq(m.f.data(), 3, grad, boundWeight * err, boundWeight);
        }
      }
      double v = m.strain(x);
      if (v > s.strain) {
        s.strain = v;
        s.fi = id;
      }
    }
    if (solid) {
      const int offset = 2 * g.n;
      const double h = .0355;
      for (int t = offset; t < 3 * g.n; t++) {
        if (!freeNode(t))
          continue;
        V v = x[t] * (1. / h);
        double L = v.norm();
        auto add = [&](double k, double goal) {
          double val = L - goal;
          V grad = v * (1. / (h * L));
          s.bending += .5 * k * val * val;
          if (sys)
            sys->eq(&t, 1, &grad, k * val, k);
        };
        add(lengthSpring, 1.);
        if (L > reach)
          add(stiff * lengthWeight, reach);
      }
      for (auto f : g.mesh.faces) {
        if (!active(f))
          continue;
        int i = f[0], j = f[1], k = f[2];
        V e = x[j] - x[i], z = x[k] - x[i];
        double area = e.cross(z).norm();
        V n = e.cross(z) * (1. / area);
        for (int t : f) {
          V v = x[t + offset] * (1. / h);
          double dot = n.dot(v);
          s.projected = std::min(s.projected, dot);
          if (shear > 0) {

            // Stable gradient with a weight frozen from the reference area.
            double w =
                shear *
                std::clamp(
                    (g.rest[j] - g.rest[i]).cross(g.rest[k] - g.rest[i]).norm(),
                    .015, 3.);
            V delta = v - n;
            s.bending += .5 * w * delta.sq();
            if (sys) {
              for (V axis : {V{1, 0, 0}, V{0, 1, 0}, V{0, 0, 1}}) {
                V q = (n * n.dot(axis) - axis) * (1. / area);
                V b = z.cross(q), c = q.cross(e);
                V grad[] = {(b + c) * -1, b, c, axis * (1. / h)};
                int ids[] = {i, j, k, t + offset};
                sys->eq(ids, 4, grad, w * delta.dot(axis), w);
              }
            }
          }
          if (dot >= target && dot <= gaugeGoal)
            continue;
          double r = dot - std::clamp(dot, target, gaugeGoal);
          double a = stiff * (r > 0 ? upperWeight : 1);
          s.bending += .5 * a * r * r;
          if (sys) {
            V q = (v - n * dot) * (1. / area);
            V b = z.cross(q), c = q.cross(e);
            V grad[] = {(b + c) * -1, b, c, n * (1. / h)};
            int ids[] = {i, j, k, t + offset};
            sys->eq(ids, 4, grad, a * r, a);
          }
        }
        // Oriented volumes of the three tetrahedra sharing a vertical edge.
        int sign = (f[0] > f[1]) + (f[1] > f[2]) + (f[0] > f[2]);
        std::sort(f.begin(), f.end());
        for (int t = 0; t < 3; t++) {
          int v = f[t], a = f[(t + 1) % 3], b = f[(t + 2) % 3];
          double sa = a < v ? 1 : -1, sb = b < v ? 1 : -1;
          V q = x[v + offset] * (1. / h);
          V l = x[a] - x[v] + (x[a + offset] - x[v + offset]) * sa;
          V r = x[b] - x[v] + (x[b + offset] - x[v + offset]) * sb;
          double mul = (sign % 2 ? -1. : 1.) / area;
          double jac = l.cross(r).dot(q) * mul;
          s.jac = std::min(s.jac, jac);
          // Principal stretch of the whole tetrahedron, not only its outer
          // skin.
          if (bulk > 0) {
            V L = x[a + g.n] - x[v + g.n], R = x[b + g.n] - x[v + g.n];
            double den = L.cross(R).z;
            V A = (l * R.y - r * L.y) * (1 / den),
              B = (r * L.x - l * R.x) * (1 / den);
            Eigen::Matrix3d F;
            F << A.x, B.x, q.x, A.y, B.y, q.y, A.z, B.z, q.z;
            Eigen::JacobiSVD<Eigen::Matrix3d> svd(F, Eigen::ComputeFullU |
                                                         Eigen::ComputeFullV);
            for (int i = 0; i < 3; i++) {
              double ratio = svd.singularValues()(i);
              double diff = ratio - std::clamp(ratio, lower, upper);
              if (!diff)
                continue;
              double k = bulk * (diff < 0 ? 2. : 1.);
              s.bending += .5 * k * diff * diff;
              if (!sys)
                continue;
              auto left = svd.matrixU().col(i);
              auto right = svd.matrixV().col(i);
              V G{left[0], left[1], left[2]};
              double j = (right[0] * R.y - right[1] * R.x) / den;
              double k2 = (right[1] * L.x - right[0] * L.y) / den;
              V C{right[0] * -ratio, right[1] * -ratio, 0};
              V grad[] = {G * (-j - k2),
                          G * j,
                          G * k2,
                          proj(v, C * (-j - k2)),
                          proj(a, C * j),
                          proj(b, C * k2),
                          G * (right[2] / h - sa * j - sb * k2),
                          G * (sa * j),
                          G * (sb * k2)};
              int ids[] = {v,       a,          b,          v + g.n,   a + g.n,
                           b + g.n, v + offset, a + offset, b + offset};
              sys->eq(ids, 9, grad, k * diff, k);
            }
          }
          if (jac >= jacobian && jac <= 1.78)
            continue;
          double val = jac - std::clamp(jac, jacobian, 1.78);
          double strength = stiff * (val > 0 ? volumeWeight : 1.);
          s.bending += .5 * strength * val * val;
          if (sys) {
            V u = r.cross(q) * mul, w = q.cross(l) * mul;
            V na = (x[b] - x[v]).cross(n) * (jac * mul);
            V nb = n.cross(x[a] - x[v]) * (jac * mul);
            V g[] = {(u + w - na - nb) * -1,
                     u - na,
                     w - nb,
                     l.cross(r) * (mul / h) - u * sa - w * sb,
                     u * sa,
                     w * sb};
            int ids[] = {v, a, b, v + offset, a + offset, b + offset};
            sys->eq(ids, 6, g, strength * val, strength);
          }
        }
      }
    }
    if (fan > 0) {
      vector<V> normals(g.mesh.faces.size());
      int ii = 0;
      for (auto [a, b, c] : g.mesh.faces)
        normals[ii++] = (x[b] - x[a]).cross(x[c] - x[a]).unit();
      for (auto &st : stars) {
        for (int j = 0; j < st.size(); j++) {
          int l = st[j];
          auto n = normals[l];
          for (int k = 0; k < j; k++) {
            int r = st[k];
            auto m = normals[r];
            double dot = n.dot(m);
            if (dot >= cone)
              continue;
            double v = cone - dot;
            s.bending += .5 * fan * v * v;
            if (!sys)
              continue;
            int ids[6], cc = 0;
            V grad[6];
            auto diff = [&](int f, V t, V u) {
              auto [a, b, c] = g.mesh.faces[f];
              V e = x[b] - x[a], z = x[c] - x[a],
                q = (t * dot - u) * (1. / e.cross(z).norm());
              auto add = [&](int i, V w) {
                for (int h = 0; h < cc; h++)
                  if (ids[h] == i) {
                    grad[h] += w;
                    return;
                  }
                grad[cc] = w;
                ids[cc++] = i;
              };
              V l = z.cross(q), r = q.cross(e);
              add(a, (l + r) * -1);
              add(b, l);
              add(c, r);
            };
            diff(l, n, m);
            diff(r, m, n);
            sys->eq(ids, cc, grad, fan * v, fan);
          }
        }
      }
    }
    id = -1;
    for (auto h : g.bends) {
      ++id;
      if (!active(h))
        continue;
      auto [i, j, k, l] = h;
      V t = x[j] - x[i];
      double len = t.norm();
      t = t * (1 / len);
      V a = x[k] - x[i], b = x[l] - x[i];
      double u = a.dot(t), v = b.dot(t);
      a -= t * u;
      b -= t * v;
      double y = a.norm(), z = b.norm();
      a = a * (1 / y);
      b = b * (1 / z);
      V n = a.cross(b);
      double sine = n.norm();
      double angle = atan2(sine, -a.dot(b));
      if (angle > s.angle) {
        s.angle = angle;
        s.hi = id;
      }
      if (sine < 1e-13)
        continue;
      double high = std::max(0., angle - lim);
      const double zmax = M_PI - lim, qmax = M_PI - angle;
      double ratio = zmax / qmax, bar = .7;
      if (high > 0)
        s.bending += cap * bar * zmax * (zmax * log(ratio) - high);
      s.bending += .5 * (angle * angle * bend + cap * high * high);
      if (!sys)
        continue;
      V c = n.cross(a) * (1. / (sine * y)), d = b.cross(n) * (1. / (sine * z));
      V e = c * (-u / len) + d * (-v / len);
      V grad[] = {(c + d + e) * -1, e, c, d};
      sys->eq(h.data(), 4, grad, bend * angle + cap * high * (1 + bar * ratio),
              bend + (high > 0 ? cap * (1 + bar * ratio * ratio) : 0));
    }
    if (!project) {
      for (auto &k : pairs) {
        auto f = gather(x, k);
        auto cc = closest(f, k.cut);
        if (cc.d2 >= catchGap * catchGap)
          continue;
        V delta;
        for (int j = 0; j < 4; j++)
          delta += x[g.n + k.ids[j]] * cc.w[j];
        double goal = std::min(catchGap, .70 * delta.norm());
        double d = sqrt(cc.d2), q = d - goal;
        if (goal == catchGap) {
          if (d < .071)
            s.over++;
        }
        if (q >= 0)
          continue;
        double bar = .65, ratio = goal / d;
        s.contacts +=
            contact * (.5 * q * q + bar * goal * (q + goal * log(ratio)));
        double k1 = contact * q * (1 + bar * ratio);
        double k2 = contact * (1 + bar * ratio * ratio);
        if (!sys)
          continue;
        V grad[4];
        for (int j = 0; j < 4; j++)
          grad[j] = cc.diff * (cc.w[j] / d);
        sys->eq(k.ids.data(), 4, grad, k1, k2);
      }
    } else
      for (auto &a : anchors) {
        double val = -a.gap;
        for (int j = 0; j < 8; j++)
          val += x[a.ids[j]].dot(a.r[j]);
        if (val >= 0)
          continue;
        const bool outer = local ? a.gap <= .004 : a.gap == .004;
        if (outer)
          s.over++;
        double k = contact * (outer ? (local ? 20. : 8.) : 1.);
        s.contacts += .5 * k * val * val;
        if (sys)
          sys->eq(a.ids, 8, a.r, k * val, k);
      }
    return s.metric + s.tether + s.contacts + s.bending;
  }
  bool safe(const Pose &x, const Pose &y, double d) const {
    for (auto &k : pairs) {
      auto a = gather(x, k);
      auto cc = closest(a, k.cut);
      if (cc.d2 > 4.01 * d * d)
        continue;
      Hit h;
      if (sweep(a, gather(y, k), k.cut, 1e-9, h))
        return false;
    }
    for (auto h : g.bends) {
      auto coord = [&](const Pose &p) {
        auto [a, b, c, d] = gather(p, {h, 2});
        V e = (b - a).unit();
        return (c - a).cross(e).unit().cross((d - a).cross(e).unit()).dot(e);
      };
      auto [i, j, k, l] = h;
      V e = (x[j] - x[i]).unit();
      if ((x[k] - x[i]).cross(e).dot((x[l] - x[i]).cross(e)) > 0 &&
          coord(x) * coord(y) < 0)
        return false;
    }
    return true;
  }
  void report(int it, double alpha, double reg) {
    if (s.hi < 0 || s.fi < 0)
      return;
    auto [a, b, c, d] = g.bends[s.hi];
    auto [i, j, k] = g.mesh.faces[s.fi];
    printf("g %6.3f jac %6.3f ", s.projected, s.jac);
    printf("%4d %6d st %6.3f (%d,%d,%d) angle %6.2f (%d,%d,%d,%d) co %6d "
           "gradient %.6f "
           "E %.4g %.4g %.4g %.4g step %.3g reg %.2g\n",
           it, int(pairs.size()), s.strain * 100, i, j, k, s.angle * 180 / M_PI,
           a, b, c, d, s.over, s.maxSlope, s.metric, s.bending, s.contacts,
           s.tether, alpha, reg);
    fflush(stdout);
  }
  double diff(const Pose &a, const Pose &b) {
    double d = 0;
    for (int i = 0; i < g.n; i++)
      d = std::max(d, (a[i] - b[i]).sq());
    return sqrt(d);
  }
  void solve(Pose &x, int steps) {
    double reg = origin.empty() ? .005 : drive.reg;
    for (int it = 0; it < steps + (drive.adaptive && mask.empty() ? 12 : 0);
         ++it) {
      if (!base.size() || diff(x, base) > .025)
        broad(x);
      if (project)
        prepare(x);
      int count = (1 + int(sliding) + int(solid)) * g.n;
      System sys(count);
      auto E = energy(x, &sys);
      if (!mask.empty()) {
        // Local solves keep material coordinates and all other nodes fixed.
        auto inactive = [&](int i) {
          return !freeNode(i / 3) || (i >= 3 * g.n && i < 6 * g.n);
        };
        std::erase_if(sys.t, [&](auto &v) {
          return inactive(v.row()) || inactive(v.col());
        });
        for (int j = 0; j < sys.size; ++j)
          if (inactive(j))
            sys.rhs[j] = 0.;
      }
      auto y = sys.solve(track + reg);
      double step = 0, dir = 0;
      for (int i = 0; i < count; i++) {
        step = std::max(step, y[i].norm());
        for (int j = 0; j < 3; j++)
          dir += component(y[i], j) * sys.rhs[i * 3 + j];
      }
      double a = std::min(1., drive.maxStep / step);
      if (drive.adaptive) {
        double rate = 0;
        for (auto &m : g.metrics) {
          auto [u, v] = m.gradient(y);
          rate = std::max(rate, u.sq() + v.sq());
        }
        if (rate > 0)
          a = std::min(a, .105 / sqrt(rate));
      }
      Pose r = x;
      double last = 0;
      for (; a > 1e-8; a *= .5) {
        for (int i = 0; i < count; i++)
          r[i] = x[i] + y[i] * a;
        last = energy(r);
        if (last < E - .00001 * a * dir && safe(x, r, a * step))
          break;
      }
      if (it < 4 || it % 10 == 0 || it + 1 == steps || a < 1e-8)
        report(it, a, reg);
      if (a <= 1e-8)
        break;
      if (a > .4)
        reg = std::max(1e-7, reg * .72);
      if (a < (drive.adaptive ? .05 : .1))
        reg = std::min(origin.empty() ? 100. : .001, reg * 2);
      x = r;
      if (drive.adaptive && it + 1 >= steps && s.projected >= .999 &&
          s.jac >= .15 && s.strain < .015 && s.contacts < .00019 &&
          s.maxSlope < .61)
        break;
    }
  }
};
