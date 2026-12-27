#pragma once

// Bound the upper rate of change of one supporting plane along either
// sign of unrotated Y, in mm per unit of the local knot parameter.
// Only call on fixed-angle spans after the .98 metric test passed.
struct Support {
  double sign;
  array<double, 4> ref{};
  double rate = -1e9;
  void visit(const Net &p, double w, int depth) {
    // Compare at equal times. If every spatial control is below the
    // reference curve at each temporal coefficient, no thickness point
    // here can attain the support, including on a rim.
    bool possible = false;
    for (int i = 0; i < 64; i++)
      if (sign * p[i].y + half + pad >= ref[i / 16]) {
        possible = true;
        break;
      }
    if (!possible)
      return;
    // For the unit normal n and midsurface X, n_t is tangent and
    // DX^T n_t = -(DX_t)^T n. Thus |n_t| <= ||DX_t||_F / .98.
    // A support point can change identity between or within knots.
    Net dt = diff(p, 16, 1), du = diff(dt, 4, w), dv = diff(dt, 1, w);
    double maxspeed = -1e9, norm2 = 0;
    for (int i = 0; i < 64; i++) {
      maxspeed = max(maxspeed, sign * dt[i].y);
      norm2 = max(norm2, du[i].sq() + dv[i].sq());
    }
    const double speed = maxspeed + half * sqrt(norm2) / .98 + 1e-8;
    // Stop early if all points are already moving inward.
    if (depth == 0 || speed < -.0001) {
      rate = max(rate, speed);
      return;
    }
    Net l, r, lo, hi;
    split(p, 4, l, r);
    for (const Net *q : {&l, &r}) {
      split(*q, 1, lo, hi);
      visit(lo, w * .5, depth - 1);
      visit(hi, w * .5, depth - 1);
    }
  }
  double bound(const std::vector<Patch> &patches, double w) {
    // Choose a material vertex with high average position. Its outer
    // skin bounds the support from below. The tangent projection of Y
    // has length at most |DX^T Y|/.98 by the same metric test.
    double best = -1e9;
    for (const auto &a : patches) {
      const Net &p = a.b;
      for (int index : {0, 3, 12, 15}) {
        double score = 0;
        for (int k = 0; k < 4; k++)
          score += sign * p[16 * k + index].y;
        if (score <= best)
          continue;
        best = score;
        Net u = diff(p, 4, w), v = diff(p, 1, w);
        double m = 0;
        for (int k = 0; k < 4; k++) {
          int j = 16 * k + index;
          m = max(m, u[j].y * u[j].y + v[j].y * v[j].y);
        }
        double b = half * sqrt(max(0., 1. - m / (.98 * .98)));
        for (int k = 0; k < 4; k++)
          ref[k] = sign * p[16 * k + index].y + b - pad;
      }
    }
    for (const auto &a : patches)
      visit(a.b, w, 4);
    if (!std::isfinite(rate) || rate <= -1e9)
      throw std::runtime_error("empty support");
    return rate;
  }
};

// Take the spatial convex hull on successively smaller patches at t=1.
// A corner provides a lower bound on the maximum absolute midplane Y,
// so only patches still competing for that maximum need subdividing.
void endSupport(const Net &p, int depth, double &best) {
  double top = 0;
  for (int i = 48; i < 64; i++)
    top = max(top, fabs(p[i].y));
  if (top <= best)
    return;
  for (int i : {48, 51, 60, 63})
    best = max(best, fabs(p[i].y));
  if (depth == 0 || top <= best + 1e-6) {
    best = top;
    return;
  }
  Net l, r, lo, hi;
  split(p, 4, l, r);
  for (const Net *q : {&l, &r}) {
    split(*q, 1, lo, hi);
    endSupport(lo, depth - 1, best);
    endSupport(hi, depth - 1, best);
  }
}

void supportRegression() {
  auto rate = [](array<double, 4> dy) {
    std::vector<Patch> planes(2);
    for (int j = 0; j < 2; j++)
      for (int i = 0; i < 64; i++)
        planes[j].b[i] = {index(i, 4) / 3., (2 * j - 1) * (10 + dy[i / 16]),
                          (i % 4) / 3.};
    return Support{1}.bound(planes, 1) + Support{-1}.bound(planes, 1);
  };
  // Both tests end lower. The second first rises between knots.
  if (fabs(rate({0, -.1, -.2, -.3}) + .6) > 1e-7 ||
      fabs(rate({0, .2, -.4, -1}) - 1.2) > 1e-7)
    throw std::runtime_error("height rate regression");
}
