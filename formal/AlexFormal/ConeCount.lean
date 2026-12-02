import Mathlib

/-!
# At most `4k` cone points on a π/k-polygon gluing (integer form)

On a π/k-polygon gluing, the total angle at a cone point `v` is `j v * (π/k)` with
`j v < 2k` (cone points have angle less than `2π`), and Gauss–Bonnet gives
`Σ_v (2π - j v * π/k) = 4π`, i.e. `Σ_v (2k - j v) = 4k`. Each summand is at least `1`,
so the number of cone points is at most `4k`.
-/

theorem cone_count_le {ι : Type*} (s : Finset ι) (k : ℕ) (j : ι → ℕ)
    (hj : ∀ v ∈ s, j v < 2 * k)
    (hgb : ∑ v ∈ s, (2 * k - j v) = 4 * k) :
    s.card ≤ 4 * k := by
  calc s.card = ∑ v ∈ s, 1 := by simp
    _ ≤ ∑ v ∈ s, (2 * k - j v) := Finset.sum_le_sum fun v hv => by have := hj v hv; omega
    _ = 4 * k := hgb
