// Work in the exact rotor frame. Only the fixed-angle stages require
// relative linear sweeps. The locked half turn has an analytic radial bound.
#include "sweep.hpp"
struct Tool {
  string name;
  int rotor;
  V p, s;
  double radius = 0;
};
struct Step {
  int k, flipped;
  double z;
  vector<Tool> tools;
};
struct Pair {
  Tool a, b;
  Bounds swept;
};
int main(int argc, char **argv) {
  const string mode = argc == 3 ? argv[2] : "";
  const bool brace = mode == "brace" || mode == "brace-f32";
  const bool alternate = brace || mode == "alternate" || mode == "alternate-f32";
  const bool draw = alternate || mode == "draw" || mode == "draw-f32";
  const bool probe = mode == "probe" || mode == "probe-f32";
  const bool nip = draw || probe || mode == "nip" || mode == "nip-f32";
  const bool closeFold = nip || mode == "close" || mode == "close-f32";
  const bool output = mode == "output" || mode == "output-f32";
  const bool take = mode == "take" || mode == "take-f32";
  const bool carry = mode == "carry" || mode == "carry-f32";
  const bool back = mode == "back" || mode == "back-f32";
  const bool curl = mode == "curl" || mode == "curl-f32";
  const bool reverse = output || take || curl || carry || back || mode == "reverse";
  const bool installed = argc == 3 && (string(argv[2]) == "installed" || string(argv[2]) == "installed-f32");
  const bool gpu = mode == "brace-f32" || mode == "alternate-f32" || mode == "output-f32" || mode == "draw-f32" || mode == "probe-f32" || mode == "nip-f32" || mode == "close-f32" || mode == "take-f32" || mode == "curl-f32" || mode == "carry-f32" || mode == "installed-f32" || mode == "back-f32";
  if (argc != 2 && !reverse && !installed && !closeFold)
    return 2;
  ifstream f(argv[1], ios::binary);
  f.exceptions(ios::badbit | ios::failbit);
  auto read = [&](auto &a) {
    f.read((char *)a.data(), sizeof(a[0]) * a.size());
  };
  array<unsigned, 3> dims;
  read(dims);
  auto [n, m, last] = dims;
  if (brace && last != 92) throw runtime_error("brace grid");
  if (alternate && (last <= 28 || last > 228 || last%2))
    throw runtime_error("wrong one-side length");
  if (n != 101250 || m != 202496 || last != (output ? 0 : alternate ? last : draw ? 28 : probe ? 4 : closeFold ? 382 : curl ? 123 : reverse ? 20 : installed ? 362 : 510))
    throw runtime_error("wrong skin");
  vector<Face> tri(m);
  read(tri);
  auto start = f.tellg();
  cin.exceptions(ios::badbit | ios::failbit);
  int frames, count, hold;
  cin >> frames >> count >> hold;
  if (closeFold ? (frames != (brace ? 111 : draw ? int(last)+5 : probe ? 9 : nip ? 391 : 383) || hold || count<190) : output ? (frames!=12 || hold || count<260) : take ? (frames!=9 || hold || count<240) : curl ? (frames != 2*(int(last)+6)+1 || hold || count<190) : carry ? (frames!=12 || hold || count<190) : back ? (frames != 69 || hold || count < 190) : installed ? (frames != 143 || hold != 0 || count<190) : (frames != (reverse ? 34 : 381) || count != 166 || hold != (reverse ? 0 : 241)))
    throw runtime_error("wrong plan");
  auto step = [&](Step &q) {
    cin >> q.k >> q.z >> q.flipped;
    q.tools.resize(count);
    for (auto &t : q.tools) {
      cin >> t.name >> t.rotor >> t.p.x >> t.p.y >> t.p.z >> t.s.x >> t.s.y >>
          t.s.z;
      t.radius = 0;
      // Bound the entire 2.4 mm spherical core, plus 8 um centre play.
      if (output && t.name.starts_with("out-pad")) t.radius = 3.9;
      if (brace && t.name.starts_with("brace-ball")) t.radius = 1.35;
      if (draw && t.name.starts_with("draw-tip")) t.radius = 1.35;
      if (nip && t.name.starts_with("nip-roller")) t.radius = 2.408;
      if (t.name == "handoff-tip")
        t.radius = 3.18;
      if ((t.rotor || ((take || output) && t.name.starts_with("take-turn-"))) && t.name.find("-pad") != string::npos)
        t.radius = 1.78;
      // Limit the compressible outer rim. The central hard land ends lower.
      if (t.name == "socket-cup" || t.name == "catch-cup") {
        const double travel = t.name == "socket-cup" ? 2.5 : 1.2;
        t.p.z -= travel * .5;
        t.s.z -= travel;
      }
      if (reverse && t.name == "tool1-cup") {
        // The compliant upper lip can move up 2.25 and radially 0.2.
        t.p.z += 2.25 * .5;
        t.s.z -= 2.25;
        t.s.x = t.s.y = 8.4;
      }
      if (!t.rotor) {
        t.p.z -= q.z;
        if (q.flipped) {
          t.p.x *= -1;
          t.p.z *= -1;
        }
      }
    }
  };
  Step a, b;
  vector<V> p(n), r(n);
  long long narrow = 0, pairs = 0;
  double radius = 0, minZ = 1e6, minOld = 1e6, minFold = 1e6;
  int turns = 0;
  for (int t = 0; t < frames; t++) {
    step(b);
    // Lift and return along identical material knots. Keep both transfer
    // dwells and both insertion strokes in the sweep.
    if (back && (!b.flipped || b.z != 124 || b.k != 510 + clamp(min(t-7,61-t),0,20)))
      throw runtime_error("wrong installed pickup");
    if (output && (!b.flipped || b.z != (t<3 ? 170 : t==3 ? 126 : t==4 ? 125.04 : 124) || b.k!=510))
      throw runtime_error("wrong supported delivery");
    if (take && (!b.flipped || b.z != (t<6?124:170) || b.k!=510))
      throw runtime_error("wrong takeoff");
    if (carry && (!b.flipped || b.z != 124 || b.k != 510))
      throw runtime_error("wrong B11 carrier");
    const int distance = min(t,frames-1-t);
    // Six stationary paper intervals span the approach and side seal.
    if (curl && (!b.flipped || b.z != 124 ||
                 b.k != 530 + distance - clamp(distance - 81,0,6)))
      throw runtime_error("wrong probe stroke");
    if (reverse && !output && !take && !curl && !back && !carry && (!b.flipped || b.z != 110 || b.k != 510 + clamp(t - 7, 0, 20)))
      throw runtime_error("wrong reverse motion");
    if (installed && (b.k != 384 + clamp(t - 10, 0, 126) || b.flipped != int(t >= 138)))
      throw runtime_error("wrong installed motion");
    if (probe && (b.flipped || b.z != 120 || b.k != 892+distance))
      throw runtime_error("wrong load or rebound");
    if (brace && (b.flipped || b.z != 120 ||
                  b.k != 892 + clamp(t-4,0,28) + clamp(t-39,0,32) + clamp(t-72,0,32)))
      throw runtime_error("brace sequence");
    if (!brace && draw && (b.flipped || b.z != 120 || b.k != 892 + max(0,t-4)))
      throw runtime_error("wrong traction stroke");
    if (!draw && !probe && closeFold && (b.flipped || b.z != 120 || b.k != 510+(nip ? min(t,219)+clamp(t-223,0,163) : t)))
      throw runtime_error("wrong closing stroke");
    if (b.k > (draw ? 892+int(last) : probe ? 896 : closeFold ? 892 : curl ? 530+int(last) : reverse ? 530 : 510) || (t && (b.k < a.k - int(back||curl||probe) || b.k > a.k + 1)))
      throw runtime_error("frame jump");
    f.seekg(start + streamoff(n * (b.k - (draw || probe ? 892 : closeFold ? 510 : curl ? 530 : reverse ? 510 : installed ? 148 : 0)) * sizeof(V)));
    read(r);
    if(gpu)
      for (auto &v:r)
        v={float(v.x),float(v.y),float(v.z)};
    Bounds paper;
    double mr = 0;
    for (int i = 0; i < n; i++) {
      auto v = r[i];
      if (!isfinite(v.x + v.y + v.z))
        throw runtime_error("bad paper");
      mr = max(mr, hypot(v.x, v.z));
      minZ = min(minZ, b.z - 44 + (b.flipped ? -v.z : v.z));
      if (b.k > 384 && t <= hold + 133) {
        minOld = min(minOld, 36 + v.z);
        minFold = min(minFold, b.z - 44 + v.z);
      }
      paper.add(v);
      paper.add(p[i]);
    }
    if (!t) {
      swap(a, b);
      swap(p, r);
      continue;
    }
    bool spin = a.flipped != b.flipped;
    if (spin) {
      turns++;
      if (a.k != b.k || a.z != b.z)
        throw runtime_error("unlocked spin");
      radius = mr;
      minZ = min(minZ, b.z - 44 - radius);
    }
    vector<Pair> test;
    for (int i = 0; i < count; i++) {
      auto l = a.tools[i], u = b.tools[i];
      if (l.name != u.name)
        throw runtime_error("lost tool");
      if (spin) {
        if (l.rotor) {
          if ((l.p - u.p).dot(l.p - u.p) > 1e-18 ||
              (l.s - u.s).dot(l.s - u.s) > 1e-18)
            throw runtime_error("moving jaw");
        } else {
          if (l.p.y + l.s.y / 2 >= paper.lo.y &&
              l.p.y - l.s.y / 2 <= paper.hi.y &&
              hypot(max(0., abs(l.p.x) - l.s.x / 2),
                    max(0., abs(l.p.z) - l.s.z / 2)) <= mr)
            throw runtime_error("unsafe spin " + l.name);
          continue;
        }
      }
      // The B09 sweep separately checks the compressed upper bellows,
      // stem, support probe and grid throughout the approach.
      if (t <= hold && l.name == "tool1-cup")
        continue;
      Bounds box;
      for (auto &c : {l, u}) {
        box.add(c.p - c.s * .5);
        box.add(c.p + c.s * .5);
      }
      if (box.overlaps(paper.lo, paper.hi))
        test.push_back({l, u, box});
    }
    for (auto face : tri) {
      pairs++;
      Bounds region;
      for (auto j : face) {
        region.add(p[j]);
        region.add(r[j]);
      }
      for (auto &[l, u, box] : test)
        if (box.overlaps(region.lo, region.hi)) {
          narrow++;
          Hull h;
          for (int k = 0; k < 3; k++) {
            h[k] = p[face[k]] - l.p;
            h[k + 3] = r[face[k]] - u.p;
          }
          if (l.radius) {
            // Only the small patch on the intended upper skin may
            // compress a porous head. Keep the full ball off other layers.
            double limit = l.radius;
            if (brace && l.name.starts_with("brace-ball")) {
              const int skin = l.name == "brace-ball0" ? 0 : 50625;
              for (int j : face) {
                const int v = j-skin;
                if (abs(v/225-203)>2 || abs(v%225-203)>2)
                  limit = 1.5;
              }
            }
            if (draw && l.name.starts_with("draw-tip")) {
              const int site = l.name == "draw-tip1" ? 4*225+112 : 112*225+4;
              for (int j : face)
                if (abs(j/225-site/225)>4 || abs(j%225-site%225)>4)
                  limit = 1.5;
            }
            if (separate(h, limit))
              continue;
          } else {
            // Endpoint half-spaces include changes in the height of a
            // telescoping part.
            bool ok = false;
            for (auto axis : {V{1, 0, 0}, V{0, 1, 0}, V{0, 0, 1}})
              for (double sign : {1., -1.}) {
                bool clear = true;
                for (int j = 0; j < 6; j++)
                  if (sign * h[j].dot(axis) <=
                      .5 * axis.dot(j < 3 ? l.s : u.s) + 1e-8)
                    clear = false;
                ok |= clear;
              }
            if (!ok && (l.name.starts_with("draw-stem") || l.name == "catch-cup" || l.name == "socket-cup" || (reverse && l.name == "tool1-cup"))) {
              // Tighten the AABB using support planes of a vertical cylinder.
              auto separates = [&](V axis) {
                for (int j = 0; j < 6; j++) {
                  V s = j < 3 ? l.s : u.s;
                  double half =
                      (s.x * hypot(axis.x, axis.y) + s.z * abs(axis.z)) * .5;
                  if (h[j].dot(axis) <= half + 1e-8)
                    return false;
                }
                return true;
              };
              V normal = (h[1] - h[0]).cross(h[2] - h[0]);
              ok = separates(normal) || separates(normal * (-1));
              for (int i = 0; i < 48 && !ok; i++) {
                double a = 6.283185307179586 * i / 48;
                V ray{cos(a), sin(a), 0};
                for (double dz :
                     {0., 1., -1., 2., -2., 3., -3., 5., -5., 8., -8.})
                  if (separates(ray + V{0, 0, dz})) {
                    ok = true;
                    break;
                  }
              }
            }
            if (ok)
              continue;
          }
          cerr << "unresolved " << u.name << " at " << t << " k=" << b.k
               << " face " << face[0] << " rel " << h[3].x << "," << h[3].y
               << "," << h[3].z << "\n";
          return 1;
        }
    }
    swap(a, b);
    swap(p, r);
  }
  if (turns != (reverse || closeFold ? 0 : 1) || minZ < 5 || (!reverse && !closeFold && minOld >= 0))
    throw runtime_error("deck control");
  if (reverse || closeFold) {
    cout << (closeFold ? "closing faces " : "reverse faces ") << pairs << " nearby " << narrow << " minZ " << minZ << endl;
    return 0;
  }
  cout << "faces " << pairs << " nearby " << narrow << " minZ " << minZ
       << " old " << minOld << " lifted " << minFold << " spin radius "
       << radius << endl;
}
