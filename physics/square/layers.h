#pragma once
// Count distinct sheets through a whole viewing window (all rays parallel
// to world Z). Boxes are in knot coordinates of the original material.
// They are search domains only. Any possible hit outside them must fail.
struct LayerBox {
  int a, b, c, d, sign;
  double low = 1e9, high = -1e9, jacobian = 1e9;
  bool interior(int i, int j) const {
    return a < i && i + 1 < b && c < j && j + 1 < d;
  }
};
struct StackWindow {
  double x, radius;
  std::vector<LayerBox> boxes;
  double cs, sn;
  V project(V p) const {
    return {p.x - x, cs * p.y + sn * p.z, cs * p.z - sn * p.y};
  }
  bool possible(const Net &net, double extra) const {
    double xmin = 1e9, xmax = -1e9, ymin = 1e9, ymax = -1e9;
    for (V p : net) {
      p = project(p);
      xmin = min(xmin, p.x);
      xmax = max(xmax, p.x);
      ymin = min(ymin, p.y);
      ymax = max(ymax, p.y);
    }
    double r = extra + pad;
    return xmin <= r && xmax >= -r && ymin <= r && ymax >= -r;
  }
  // Enclose Z of every possible hit at the centre ray at the start.
  void refine(const Net &net, LayerBox &box, int depth = 0) const {
    if (!possible(net, 0))
      return;
    if (depth < 18) {
      Net l, r;
      split(net, depth % 2 ? 4 : 1, l, r);
      refine(l, box, depth + 1);
      refine(r, box, depth + 1);
      return;
    }
    for (V p : net) {
      double z = project(p).z;
      box.low = min(box.low, z - pad);
      box.high = max(box.high, z + pad);
    }
  }
  void check(const std::vector<Patch> &patches, int n, double angle,
             bool start) {
    cs = cos(angle);
    sn = sin(angle);
    for (int i = 0; i < n; i++)
      for (int j = 0; j < n; j++) {
        const Net &net = patches[i * n + j].b;
        // Offsetting either way along any unit director moves each
        // coordinate by at most half the thickness.
        if (!possible(net, radius + half))
          continue;
        LayerBox *hit = nullptr;
        for (auto &box : boxes)
          if (box.interior(i, j)) {
            if (hit)
              throw std::runtime_error("overlapping material windows");
            hit = &box;
          }
        if (!hit)
          throw std::runtime_error(
              "possible unclassified ply or perimeter contact");
        Net u = diff(net, 4, 150. / n), v = diff(net, 1, 150. / n);
        for (V a : u)
          for (V b : v) {
            double det =
                a.x * (b.y * cs + b.z * sn) - b.x * (a.y * cs + a.z * sn);
            hit->jacobian = min(hit->jacobian, hit->sign * det - pad);
          }
        if (start) {
          Net first = net;
          for (int k = 16; k < 64; k++)
            first[k] = first[k % 16];
          refine(first, *hit);
        }
      }
    // Every perimeter cell was excluded above by a separating X or Y
    // coordinate. Thus each curved edge can be replaced by its chord
    // for computing winding. No time, offset or ray in the window can
    // cross this perimeter.
    double previous = 1e9;
    for (const auto &box : boxes) {
      if (!(box.jacobian > 0 && box.jacobian < 1e9))
        throw std::runtime_error("unresolved projection or empty box");
      if (!start)
        continue;
      auto corner = [&](int i, int j) {
        return project(patches[i * n + j].b[0]);
      };
      double turn = 0;
      auto edge = [&](V a, V b) {
        turn += atan2(a.x * b.y - b.x * a.y, a.x * b.x + a.y * b.y);
      };
      for (int i = box.a; i < box.b; i++) {
        edge(corner(i, box.c), corner(i + 1, box.c));
        edge(corner(i + 1, box.d), corner(i, box.d));
      }
      for (int j = box.c; j < box.d; j++) {
        edge(corner(box.b, j), corner(box.b, j + 1));
        edge(corner(box.a, j + 1), corner(box.a, j));
      }
      if (fabs(turn - 2 * acos(-1.) * box.sign) > 1e-7)
        throw std::runtime_error("unexpected winding number");
      if (!(box.low <= box.high && box.high < previous))
        throw std::runtime_error("unresolved initial layer order");
      previous = box.low;
    }
  }
  void print() const {
    printf("{\"x\":%g,\"radius\":%g,\"layers\":[", x, radius);
    for (int k = 0; k < int(boxes.size()); k++) {
      const auto &b = boxes[k];
      printf("%s{\"box\":[%d,%d,%d,%d],\"sign\":%d,\"minDet\":%.12g,\"startZ\":"
             "[%.12g,%.12g]}",
             k ? "," : "", b.a, b.b, b.c, b.d, b.sign, b.jacobian, b.low,
             b.high);
    }
    printf("]}");
  }
};
