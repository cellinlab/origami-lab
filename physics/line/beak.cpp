#include "sweep.hpp"
// C17: each body is bounded by a box, a ball, or a moving line of balls.
// For a straight shaft use sqrt(r*r + (pitch/2)^2), which also covers
// the circular cross-section halfway between consecutive ball centres.
struct Tool {
  string name;
  V a, b;
  double r;
  V size;
};
struct Body {
  string name;
  Bounds box;
  vector<array<V, 2>> balls;
  double radius;
  V axis{}, endAxis{};
  double padAllowance = 0;
  Body(Tool l, Tool h) : name(l.name) {
    V ext = l.r ? V{l.r, l.r, l.r} : l.size * .5;
    for (auto x : {l.a, l.b, h.a, h.b}) {
      box.add(x - ext);
      box.add(x + ext);
    }
    if (!l.r)
      return;
    auto len = [](V p) { return sqrt(p.dot(p)); };
    auto u = l.b - l.a, v = h.b - h.a;
    if (name.starts_with("pad-")) {
      axis = u;
      endAxis = v;
      const V mid = (u + v) * .5;
      const V unit = mid * (1 / len(mid));
      // Lower bound on interpolated axis length.
      padAllowance = .04 * min(unit.dot(u), unit.dot(v));
      if (padAllowance <= 0)
        throw runtime_error("pad tilt");
      balls.push_back({l.a, h.a});
      return;
    }
    auto length = max(len(u), len(v));
    int intervals = ceil(length / .8);
    radius = l.r;
    if (intervals)
      radius = hypot(radius, .5 * length / intervals);
    else if (name == "nose" || name.starts_with("finger-"))
      radius -= .02;
    for (int i = 0; i <= intervals; i++) {
      double t = double(i) / max(1, intervals);
      balls.push_back({l.a + u * t, h.a + v * t});
    }
  }
  bool clear(Hull p) const {
    if (balls.empty())
      return false;
    for (auto e : balls) {
      Hull rel;
      Bounds b;
      for (int t = 0; t < 6; t++) {
        rel[t] = p[t] - e[t / 3];
        b.add(rel[t]);
      }
      if (padAllowance) {
        // Dot product of two affine vectors is quadratic. All three
        // Bernstein coefficients must be behind the compliant face limit.
        for (int j = 0; j < 3; j++) {
          V u = rel[j], v = rel[j + 3];
          if (max({u.dot(axis), v.dot(endAxis),
                   .5 * (u.dot(endAxis) + v.dot(axis))}) >= padAllowance - 1e-8)
            return false;
        }
      } else {
        V r{radius, radius, radius};
        if (b.overlaps(r * (-1), r) && !separate(rel, radius))
          return false;
      }
    }
    return true;
  }
};
int main(int argc, char **argv) {
  if (argc != 3)
    return 2;
  double table = stod(argv[2]);
  ifstream g(argv[1], ios::binary);
  g.exceptions(ios::badbit | ios::failbit);
  auto read = [&](auto &v) {
    g.read((char *)v.data(), v.size() * sizeof(v[0]));
  };
  array<unsigned, 3> dims;
  read(dims);
  auto [n, f, m] = dims;
  if (n != 104860 || f != 209716 || m != 211)
    throw runtime_error("dimensions");
  vector<Face> faces(f);
  read(faces);
  vector<V> a(n), b(n);
  vector<array<float, 3>> raw(n);
  cin.exceptions(ios::badbit | ios::failbit);
  double datum;
  int count;
  cin >> datum >> count;
  if (count != 42)
    throw runtime_error("missing parts");
  vector<Tool> old(count), now(count);
  double low = 1e5, high = -1e5;
  long long near = 0;
  for (unsigned k = 0; k <= m; k++) {
    read(raw);
    for (int j = 0; j < n; j++) {
      auto [x, y, z] = raw[j];
      b[j] = {x, y, z + datum};
      if (!isfinite(x + y + z))
        throw runtime_error("nonfinite grid");
      low = min(low, b[j].z);
      high = max(high, b[j].z);
      if (low < table) {
        cerr << "table at " << k << " by " << table - low;
        return 1;
      }
    }
    vector<Body> bodies;
    Bounds paper;
    for (int i = 0; i < n; i++) {
      paper.add(a[i]);
      paper.add(b[i]);
    }
    for (int j = 0; j < count; j++) {
      Tool &t = now[j];
      cin >> t.name >> t.a.x >> t.a.y >> t.a.z >> t.b.x >> t.b.y >> t.b.z >>
          t.r >> t.size.x >> t.size.y >> t.size.z;
      if (!k || t.name == "plate")
        continue;
      if (t.name != old[j].name)
        throw runtime_error("part change");
      Body s(old[j], t);
      // Only check bodies that overlap the swept sheet AABB.

      if (s.box.overlaps(paper.lo, paper.hi))
        bodies.push_back(std::move(s));
    }
    if (k)
      for (auto ids : faces) {
        Bounds box;
        Hull h;
        for (int i = 0; i < 3; i++) {
          box.add(h[i] = a[ids[i]]);
          box.add(h[i + 3] = b[ids[i]]);
        }
        for (auto &s : bodies)
          if (s.box.overlaps(box.lo, box.hi)) {
            near++;
            if (!s.clear(h)) {
              cerr << s.name << " unresolved at " << k << " face " << ids[0]
                   << "," << ids[1] << "," << ids[2];
              return 1;
            }
          }
      }
    swap(old, now);
    swap(a, b);
  }
  cout << "Z " << low << " .. " << high << " face-intervals " << f * m
       << " narrow " << near << "\n";
}
