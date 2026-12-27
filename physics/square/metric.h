#pragma once
// Enclosures for the metric on both sides of the neutral surface and
// throughout the solid. G = [F_u,F_v], B_ij = n.F_ij. Dn=-G g^-1 B,
// hence g(z)=g-2 z B + z^2 B g^-1 B and the third stretch is exactly 1.
V cross(V a, V b) {
  return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
struct Limit {
  double l, h;
};
Limit metric(const Block &z, V normal, V u, V v, double l, double k) {
  if (l <= 0)
    return {0, 1e30};
  double lo = 1, hi = 1, sq = 0, tangent2 = 0;
#ifdef JIN_KAMI
  double lift = 1;
#endif
  for (int i = 0; i < 64; i++) {
    V a = z.u[i], b = z.v[i], e = z.uu[i], f = z.uv[i], g = z.vv[i];
    double A = a.dot(normal), D = b.dot(normal);
    sq = max(sq, A * A + D * D);
    double E = e.dot(normal), F = f.dot(normal), H = g.dot(normal);
    tangent2 = max(tangent2, (e - normal * E).sq() + 2 * (f - normal * F).sq() +
                                 (g - normal * H).sq());
    // g is above its affine tangent at the mean and below the convex
    // combination of the individual squared coefficients.
    double uu = u.dot(a) * 2 - u.sq(), uv = u.dot(b) + v.dot(a) - u.dot(v),
           vv = v.dot(b) * 2 - v.sq();
    for (double h : {-2 * half, 2 * half}) {
      lo = min(lo, small(uu + h * E, uv + h * F, vv + h * H));
      // For unit d, project the offset tangent onto Jd. Writing
      // a = |Jd|^2 and b = d^T B d, it suffices to prove
      // a - z*b >= .98 sqrt(a). AM-GM gives sqrt(a) <= (1+a)/2.
      // Keep the historical certificate unchanged on the 71 um path.
#ifdef JIN_KAMI
      lift = min(lift, small(.51 * uu + .5 * h * E, .51 * uv + .5 * h * F,
                             .51 * vv + .5 * h * H));
#endif
      hi = max(hi, -small(-a.sq() + h * E, -a.dot(b) + h * F, -b.sq() + h * H));
    }
  }
  // The projected tangent matrix is orientation preserving (sym part
  // positive), so the true normal lies in the hemisphere of 'normal'.
  double sine = min(1., sqrt(sq) / l + pad);
  double loss =
      2 * half *
          (sine * sqrt(tangent2) + (1 - sqrt(max(0., 1 - sine * sine))) * k) +
      pad;
  double delta = half * k / l;
  double lower = sqrt(max(0., lo - loss));
#ifdef JIN_KAMI
  if (lift - .5 * loss > .49 + pad)
    lower = max(lower, .98);
#endif
  return {lower, sqrt(hi + loss + delta * delta)};
}
bool violates(const Block &z, int i) {
  V a = z.u[i], b = z.v[i], n = cross(a, b);
  double A = a.sq(), C = a.dot(b), D = b.sq(), det = n.sq();
  if (det < 1e-10)
    return true;
  n = n.unit();
  double e = n.dot(z.uu[i]) * half, f = n.dot(z.uv[i]) * half,
         g = n.dot(z.vv[i]) * half;
  for (double t : {-2., 2.}) {
    double p = A + t * e + (D * e * e - 2 * C * e * f + A * f * f) / det;
    double q = C + t * f + (D * e * f - C * (f * f + e * g) + A * f * g) / det;
    double r = D + t * g + (D * f * f - 2 * C * f * g + A * g * g) / det;
    if (small(p, q, r) < .98 * .98 || -small(-p, -q, -r) > 1.02 * 1.02)
      return true;
  }
  return false;
}
