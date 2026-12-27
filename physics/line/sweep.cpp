// Sweep tools relative to every face of the closed Kami motion mesh.
// For affine interpolation each relative point on a moving triangle is
// contained in the convex hull of its six relative endpoint vertices.
#include <algorithm>
#include <array>
#include <cmath>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>
using namespace std;
struct V {
  double x, y, z;
  V operator+(V a) const { return {x + a.x, y + a.y, z + a.z}; }
  V operator-(V a) const { return {x - a.x, y - a.y, z - a.z}; }
  V operator*(double t) const { return {x * t, y * t, z * t}; }
  double dot(V a) const { return x * a.x + y * a.y + z * a.z; }
  V cross(V a) const {
    return {y * a.z - z * a.y, z * a.x - x * a.z, x * a.y - y * a.x};
  }
};
using Hull = array<V, 6>;
using Face = array<unsigned, 3>;
// Any single projection separating all six vertices from the sphere
// suffices. No result is treated as unresolved, including grazing contact.
bool separate(const Hull &p, double r, int depth = 0) {
  auto test = [&](V axis) {
    double l = sqrt(axis.dot(axis));
    if (l < 1e-12)
      return false;
    for (auto v : p)
      if (v.dot(axis) <= (r + 1e-8) * l)
        return false;
    return true;
  };
  V m[3];
  for (int i = 0; i < 3; i++)
    m[i] = (p[i] + p[i + 3]) * .5;
  V n = (m[1] - m[0]).cross(m[2] - m[0]);
  if (test(n) || test(n * (-1)))
    return true;
  for (int i = 0; i < 3; i++) {
    V a = m[i], b = m[(i + 1) % 3], d = b - a;
    if (test(a) || test(a * d.dot(d) - d * d.dot(a)))
      return true;
  }
  if (depth == 10)
    return false;
  Hull left = p, right = p;
  for (int i = 0; i < 3; i++)
    left[i + 3] = right[i] = m[i];
  return separate(left, r, depth + 1) && separate(right, r, depth + 1);
}
struct Bounds {
  V lo{1e6, 1e6, 1e6}, hi{-1e6, -1e6, -1e6};
  void add(V p) {
    lo = {min(lo.x, p.x), min(lo.y, p.y), min(lo.z, p.z)};
    hi = {max(hi.x, p.x), max(hi.y, p.y), max(hi.z, p.z)};
  }
  bool overlaps(V a, V b) const {
    return lo.x <= b.x && lo.y <= b.y && lo.z <= b.z && hi.x >= a.x &&
           hi.y >= a.y && hi.z >= a.z;
  }
};
struct Node {
  int k;
  V head, ball;
};
struct Tool {
  string id;
  V lo, hi;
  int frame;
};
int main(int argc, char **argv) {
  if (argc != 2)
    return 2;
  ifstream g(argv[1], ios::binary);
  g.exceptions(ios::badbit | ios::failbit);
  unsigned n, m, spans;
  auto read = [&](auto *p, size_t count = 1) {
    g.read(reinterpret_cast<char *>(p), sizeof(*p) * count);
  };
  read(&n);
  read(&m);
  read(&spans);
  if (n != 101250 || m != 202496 || spans != 510)
    throw runtime_error("grid dimensions");
  vector<Face> faces(m);
  read(faces.data(), m);
  auto start = g.tellg();
  int count, j, tools;
  double datum, near, far;
  cin.exceptions(ios::badbit | ios::failbit);
  cin >> count >> datum >> j >> near >> far >> tools;
  vector<Tool> boxes(tools);
  for (auto &b : boxes)
    cin >> b.id >> b.frame >> b.lo.x >> b.lo.y >> b.lo.z >> b.hi.x >> b.hi.y >>
        b.hi.z;
  vector<Node> motion(count);
  for (auto &q : motion)
    cin >> q.k >> q.head.y >> q.head.z >> q.ball.y >> q.ball.z;
  vector<V> a(n), b(n);
  auto get = [&](int k, vector<V> &s) {
    g.seekg(start + streamoff(k * n * sizeof(V)));
    read(s.data(), n);
    for (auto &p : s) {
      p.z += datum;
      if (!isfinite(p.x + p.y + p.z))
        throw runtime_error("nonfinite vertex");
    }
  };
  get(motion[0].k, a);
  long long pairs = 0, close = 0, checked = 0;
  double minZ = 1e6, maxZ = -1e6;
  auto foreign = [&](unsigned idx) {
    int u = idx % (n / 2);
    return hypot(u % 225 - j, u / 225 - j) * 150 / 224 > 8;
  };
  for (int i = 1; i < count; i++) {
    Node l = motion[i - 1], r = motion[i];
    if (r.k - l.k < 0 || r.k - l.k > 1)
      throw runtime_error("skipped frame");
    get(r.k, b);
    for (auto f : faces) {
      pairs++;
      Bounds world;
      for (auto id : f) {
        world.add(a[id]);
        world.add(b[id]);
      }
      minZ = min(minZ, world.lo.z);
      maxZ = max(maxZ, world.hi.z);
      if (world.lo.x > 50 || world.hi.x < -50 || world.hi.z >= 126 ||
          world.lo.z <= 4)
        throw runtime_error("outside working volume");
      if (world.lo.x > 22 || world.hi.x < -22)
        continue;
      for (auto &box : boxes) {
        V dl = box.frame == 1 ? l.head : box.frame == 2 ? l.ball : V{};
        V dr = box.frame == 1 ? r.head : box.frame == 2 ? r.ball : V{};
        if (!world.overlaps(box.lo + V{0, min(dl.y, dr.y), min(dl.z, dr.z)},
                            box.hi + V{0, max(dl.y, dr.y), max(dl.z, dr.z)}))
          continue;
        Bounds rel;
        for (auto id : f) {
          rel.add(a[id] - dl);
          rel.add(b[id] - dr);
        }
        if (rel.overlaps(box.lo, box.hi)) {
          cerr << "possible strike " << box.id << " interval " << i << " k "
               << r.k << " vertex " << f[0] << " xyz " << a[f[0]].x << " "
               << a[f[0]].y << " " << a[f[0]].z << endl;
          return 1;
        }
      }
      if (world.lo.x > far || world.hi.x < -far)
        continue;
      Hull rel;
      Bounds bb;
      for (int u = 0; u < 3; u++) {
        bb.add(rel[u] = a[f[u]] - l.ball);
        bb.add(rel[u + 3] = b[f[u]] - r.ball);
      }
      if (!bb.overlaps({-far, -far, -far}, {far, far, far}))
        continue;
      checked++;
      bool local = !foreign(f[0]) && !foreign(f[1]) && !foreign(f[2]);
      if (local)
        close++;
      if (!separate(rel, local ? near : far)) {
        cerr << "tip unresolved " << i << " k " << r.k << " local " << local
             << " vertex " << f[0] << endl;
        return 1;
      }
    }
    a.swap(b);
  }
  cout << "faces x intervals " << pairs << ", close tests " << checked
       << ", on patch " << close << ", z " << minZ << ".." << maxZ << endl;
}
