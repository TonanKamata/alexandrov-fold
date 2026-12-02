import AlexFormal.CrossingFree
import AlexFormal.ConeCount

/-!
# The bound `2 ^ (64 · |V|)` on crossing-free subsets, and `2 ^ (256 k)`

We branch on an arc `x` of large degree in the crossing graph (`exists_large_degree`):
`ind W ≤ ind (W - x) + ind (W - N[x])`. Each arc removed while `W` has between
`2^i · 4m` and `2^(i+1) · 4m` arcs costs a factor `2 ^ eps i`, where
`eps i = 4 (i + 2) / 4^i`; the costs sum to at most `64 m`.
-/

open Finset
open scoped Classical

namespace AlexFormal

/-- The cost of one arc in the dyadic phase `i`. -/
noncomputable def eps (i : ℕ) : ℝ := 4 * (i + 2) / 4 ^ i

lemma eps_pos (i : ℕ) : 0 < eps i := by unfold eps; positivity

lemma eps_succ_le (i : ℕ) : eps (i + 1) ≤ eps i := by
  unfold eps
  rw [div_le_div_iff₀ (by positivity) (by positivity)]
  push_cast
  rw [pow_succ]
  have h : (0 : ℝ) ≤ 4 ^ i := by positivity
  nlinarith [mul_nonneg h (by positivity : (0 : ℝ) ≤ 12 * (i : ℝ) + 20)]

lemma eps_anti : Antitone eps := antitone_nat_of_succ_le eps_succ_le

/-- The cost of removing an arc from a set of `j + 1` arcs, for `m` vertices. -/
noncomputable def delta (m j : ℕ) : ℝ :=
  if j + 1 < 4 * m then 1 else min 1 (eps (Nat.log 2 ((j + 1) / (4 * m))))

lemma delta_le_one (m j : ℕ) : delta m j ≤ 1 := by
  unfold delta; split_ifs
  · exact le_rfl
  · exact min_le_left _ _

lemma delta_pos (m j : ℕ) : 0 < delta m j := by
  unfold delta; split_ifs
  · exact one_pos
  · exact lt_min one_pos (eps_pos _)

lemma delta_anti (m : ℕ) : Antitone (delta m) := by
  intro j j' h
  unfold delta
  by_cases h1 : j' + 1 < 4 * m
  · rw [if_pos h1, if_pos (by omega)]
  · rw [if_neg h1]
    by_cases h2 : j + 1 < 4 * m
    · rw [if_pos h2]; exact min_le_left _ _
    · rw [if_neg h2]
      exact min_le_min_left _
        (eps_anti (Nat.log_mono_right (Nat.div_le_div_right (by omega))))

/-- The total cost of a set of `n` arcs. -/
noncomputable def H (m n : ℕ) : ℝ := ∑ j ∈ range n, delta m j

lemma H_drop (m k d : ℕ) (hd : d ≤ k) : H m (k - d) + d * delta m k ≤ H m k := by
  unfold H
  rw [← sum_range_add_sum_Ico _ (Nat.sub_le k d)]
  have := card_nsmul_le_sum (Ico (k - d) k) (delta m) (delta m k)
    (fun j hj => delta_anti m (mem_Ico.1 hj).2.le)
  rw [Nat.card_Ico, Nat.sub_sub_self hd, nsmul_eq_mul] at this
  linarith

lemma two_rpow_ge (x : ℝ) : 1 + x * Real.log 2 ≤ (2 : ℝ) ^ x := by
  rw [Real.rpow_def_of_pos (by norm_num)]
  calc 1 + x * Real.log 2 = Real.log 2 * x + 1 := by ring
    _ ≤ Real.exp (Real.log 2 * x) := Real.add_one_le_exp _

lemma step_one (d : ℕ) : 1 + (2 : ℝ) ^ (-(d * (1 : ℝ))) ≤ (2 : ℝ) ^ (1 : ℝ) := by
  rw [Real.rpow_one]
  have h : (2 : ℝ) ^ (-(d * (1 : ℝ))) ≤ 1 :=
    Real.rpow_le_one_of_one_le_of_nonpos (by norm_num)
      (by have : (0 : ℝ) ≤ d := Nat.cast_nonneg d; linarith)
  linarith

/-- One branching step: `1 + 2 ^ (-d δ) ≤ 2 ^ δ` when the degree `d` is large. -/
lemma step (m k d : ℕ) (hm : 0 < m) (hk : 4 * m ≤ k + 1)
    (hdeg : (k + 1) ^ 2 ≤ 32 * m ^ 2 * d) :
    1 + (2 : ℝ) ^ (-(d * delta m k)) ≤ (2 : ℝ) ^ (delta m k) := by
  unfold delta
  rw [if_neg (by omega)]
  obtain ⟨i, hi⟩ : ∃ i, i = Nat.log 2 ((k + 1) / (4 * m)) := ⟨_, rfl⟩
  rw [← hi]
  rcases le_total 1 (eps i) with h | h
  · rw [min_eq_left h]; exact step_one d
  rw [min_eq_right h]
  -- the phase gives `4 ^ i ≤ 2 d`
  have hpow : 2 ^ i * (4 * m) ≤ k + 1 := by
    have h0 : (k + 1) / (4 * m) ≠ 0 := (Nat.div_pos hk (by omega)).ne'
    have := Nat.pow_log_le_self 2 h0
    rw [← hi] at this
    exact (Nat.le_div_iff_mul_le (by omega)).1 this
  have hsq : (2 ^ i * (4 * m)) ^ 2 ≤ 32 * m ^ 2 * d := le_trans (Nat.pow_le_pow_left hpow 2) hdeg
  have e4 : (4 : ℕ) ^ i = (2 ^ i) ^ 2 := by rw [← pow_mul, mul_comm, pow_mul]; norm_num
  have h16 : 16 * m ^ 2 * 4 ^ i ≤ 16 * m ^ 2 * (2 * d) := by
    rw [e4]
    calc 16 * m ^ 2 * (2 ^ i) ^ 2 = (2 ^ i * (4 * m)) ^ 2 := by ring
      _ ≤ 32 * m ^ 2 * d := hsq
      _ = 16 * m ^ 2 * (2 * d) := by ring
  have h4 : 4 ^ i ≤ 2 * d := Nat.le_of_mul_le_mul_left h16 (by positivity)
  have h4r : (4 : ℝ) ^ i ≤ 2 * d := by exact_mod_cast h4
  -- so `d · eps i ≥ 2 (i + 2)`
  have hde : (2 * ((i : ℝ) + 2)) ≤ d * eps i := by
    unfold eps
    rw [mul_div_assoc', le_div_iff₀ (by positivity)]
    nlinarith [h4r, (by positivity : (0 : ℝ) ≤ (i : ℝ) + 2)]
  have hA : (2 : ℝ) ^ (-(d * eps i)) ≤ (2 : ℝ) ^ (-(((2 * (i + 2) : ℕ)) : ℝ)) :=
    Real.rpow_le_rpow_of_exponent_le (by norm_num) (by push_cast; linarith)
  have hB : (2 : ℝ) ^ (-(((2 * (i + 2) : ℕ)) : ℝ)) = ((4 : ℝ) ^ i * 16)⁻¹ := by
    rw [Real.rpow_neg (by norm_num), Real.rpow_natCast, pow_mul]
    norm_num [pow_add]
  have hC : ((4 : ℝ) ^ i * 16)⁻¹ ≤ eps i / 2 := by
    unfold eps
    have hq : 0 < ((4 : ℝ) ^ i)⁻¹ := by positivity
    rw [mul_inv, div_eq_mul_inv (4 * ((i : ℝ) + 2))]
    nlinarith [mul_nonneg hq.le (Nat.cast_nonneg i : (0 : ℝ) ≤ i)]
  have hD := two_rpow_ge (eps i)
  nlinarith [eps_pos i, Real.log_two_gt_d9]

lemma H_mono (m : ℕ) : Monotone (H m) := by
  intro a b h
  unfold H
  exact sum_le_sum_of_subset_of_nonneg (range_mono h) (fun j _ _ => (delta_pos m j).le)

lemma H_block (m K : ℕ) (hm : 0 < m) :
    H m (2 ^ K * (4 * m)) ≤ 4 * m + ∑ i ∈ range K, (2 : ℝ) ^ i * (4 * m) * min 1 (eps i) := by
  induction K with
  | zero =>
    simp only [pow_zero, one_mul, range_zero, sum_empty, add_zero]
    calc H m (4 * m) ≤ ∑ j ∈ range (4 * m), (1 : ℝ) := sum_le_sum fun j _ => delta_le_one m j
      _ = 4 * m := by simp
  | succ K ih =>
    have e : 2 ^ (K + 1) * (4 * m) = 2 ^ K * (4 * m) + 2 ^ K * (4 * m) := by ring
    unfold H at ih ⊢
    rw [e, ← sum_range_add_sum_Ico _ (Nat.le_add_right _ _), sum_range_succ]
    have hI : ∑ j ∈ Ico (2 ^ K * (4 * m)) (2 ^ K * (4 * m) + 2 ^ K * (4 * m)), delta m j
        ≤ (2 : ℝ) ^ K * (4 * m) * min 1 (eps K) := by
      have := sum_le_card_nsmul (Ico (2 ^ K * (4 * m)) (2 ^ K * (4 * m) + 2 ^ K * (4 * m)))
        (delta m) (min 1 (eps K)) (fun j hj => by
          have hj1 := (mem_Ico.1 hj).1
          have h4 : ¬ j + 1 < 4 * m := by
            have : 4 * m ≤ 2 ^ K * (4 * m) := Nat.le_mul_of_pos_left _ (by positivity)
            omega
          unfold delta
          rw [if_neg h4]
          refine min_le_min_left _ (eps_anti ?_)
          exact Nat.le_log_of_pow_le (by norm_num) ((Nat.le_div_iff_mul_le (by omega)).2 (by omega)))
      rw [Nat.card_Ico, Nat.add_sub_cancel, nsmul_eq_mul] at this
      push_cast at this
      linarith
    linarith

/-- `∑_{3 ≤ i < K + 3} (i + 2) / 2^i`, in closed form. -/
lemma geom_tail (K : ℕ) :
    ∑ x ∈ range K, ((x : ℝ) + 5) / 2 ^ (x + 3) = 3 / 2 - (2 * K + 12) / 2 ^ (K + 3) := by
  induction K with
  | zero => norm_num
  | succ K ih =>
    rw [sum_range_succ, ih]
    push_cast
    field_simp
    ring

/-- The total cost of any set of arcs is at most `64 m` (in fact `56 m`): the phases
`i = 0, 1, 2` cost at most `4m + 8m + 16m`, and the phases `i ≥ 3` cost
`16 m ∑_{i ≥ 3} (i + 2) / 2^i = 24 m`. -/
lemma H_le (m n : ℕ) (hm : 0 < m) : H m n ≤ 64 * m := by
  have h1 : n ≤ 2 ^ (3 + n) * (4 * m) :=
    calc n ≤ 2 ^ n := (Nat.lt_two_pow_self).le
      _ ≤ 2 ^ (3 + n) := Nat.pow_le_pow_right (by norm_num) (by omega)
      _ ≤ 2 ^ (3 + n) * (4 * m) := Nat.le_mul_of_pos_right _ (by omega)
  have hm' : (0 : ℝ) ≤ m := Nat.cast_nonneg m
  have hhead : ∑ i ∈ range 3, (2 : ℝ) ^ i * (4 * m) * min 1 (eps i) ≤ 28 * m := by
    calc ∑ i ∈ range 3, (2 : ℝ) ^ i * (4 * m) * min 1 (eps i)
        ≤ ∑ i ∈ range 3, (2 : ℝ) ^ i * (4 * m) * 1 :=
          sum_le_sum fun i _ => mul_le_mul_of_nonneg_left (min_le_left _ _) (by positivity)
      _ = 28 * m := by simp [sum_range_succ]; ring
  have htail : ∑ x ∈ range n, (2 : ℝ) ^ (3 + x) * (4 * m) * min 1 (eps (3 + x))
      ≤ 16 * m * ∑ x ∈ range n, ((x : ℝ) + 5) / 2 ^ (x + 3) := by
    rw [mul_sum]
    apply sum_le_sum
    intro x _
    refine (mul_le_mul_of_nonneg_left (min_le_right _ _) (by positivity)).trans (le_of_eq ?_)
    unfold eps
    rw [show (4 : ℝ) ^ (3 + x) = 2 ^ (x + 3) * 2 ^ (x + 3) by
      rw [← mul_pow, add_comm]; norm_num]
    rw [add_comm 3 x]
    push_cast
    field_simp
    ring
  have hpos : 0 ≤ (2 * (n : ℝ) + 12) / 2 ^ (n + 3) := by positivity
  calc H m n ≤ H m (2 ^ (3 + n) * (4 * m)) := H_mono m h1
    _ ≤ 4 * m + ∑ i ∈ range (3 + n), (2 : ℝ) ^ i * (4 * m) * min 1 (eps i) :=
        H_block m (3 + n) hm
    _ = 4 * m + (∑ i ∈ range 3, (2 : ℝ) ^ i * (4 * m) * min 1 (eps i)
          + ∑ x ∈ range n, (2 : ℝ) ^ (3 + x) * (4 * m) * min 1 (eps (3 + x))) := by
        rw [sum_range_add]
    _ ≤ 4 * m + (28 * m + 16 * m * (3 / 2 - (2 * n + 12) / 2 ^ (n + 3))) := by
        rw [← geom_tail]; linarith
    _ ≤ 64 * m := by nlinarith

namespace ArcSystem

variable {V A : Type*} (S : ArcSystem V A) [Fintype V]

include S in
lemma card_pos_of_mem {W : Finset A} {a : A} (_ : a ∈ W) : 0 < Fintype.card V := by
  have h1 := S.card_ends a
  have h2 := card_le_univ (S.ends a)
  omega

lemma ind_empty : S.ind ∅ = 1 := by
  unfold ind
  rw [powerset_empty, filter_singleton, if_pos (by simp [Indep])]
  rfl

theorem ind_le_rpow (n : ℕ) :
    ∀ W : Finset A, W.card = n → (S.ind W : ℝ) ≤ (2 : ℝ) ^ H (Fintype.card V) n := by
  induction n using Nat.strong_induction_on with
  | _ n ih =>
  intro W hW
  rcases n with _ | k
  · rw [card_eq_zero] at hW
    subst hW
    rw [S.ind_empty]
    simp [H]
  obtain ⟨a, ha⟩ : W.Nonempty := by rw [← card_pos]; omega
  have hm := S.card_pos_of_mem ha
  set m := Fintype.card V with hm_def
  -- an arc to branch on, with the branching inequality for its degree
  obtain ⟨x, hx, hstep⟩ : ∃ x ∈ W, 1 + (2 : ℝ) ^ (-((W.filter (S.Cross x)).card * delta m k))
      ≤ (2 : ℝ) ^ (delta m k) := by
    by_cases hsmall : k + 1 < 4 * m
    · refine ⟨a, ha, ?_⟩
      have : delta m k = 1 := by unfold delta; rw [if_pos hsmall]
      rw [this]; exact step_one _
    · obtain ⟨x, hx, hdeg⟩ := S.exists_large_degree W hm (by omega)
      exact ⟨x, hx, step m k _ hm (by omega) (by rw [← hW]; exact hdeg)⟩
  set d := (W.filter (S.Cross x)).card with hd_def
  have hsub : W.filter (S.Cross x) ⊆ W.erase x := by
    intro y hy
    obtain ⟨hyW, hc⟩ := mem_filter.1 hy
    exact mem_erase.2 ⟨fun h => S.not_cross_self x (h ▸ hc), hyW⟩
  have hdk : d ≤ k := by
    have := card_le_card hsub
    rw [card_erase_of_mem hx, hW] at this
    simpa using this
  have hnb : S.nbhd W x ⊆ W := insert_subset hx (filter_subset _ _)
  have hcard_nb : (S.nbhd W x).card = d + 1 := by
    unfold nbhd
    rw [card_insert_of_notMem]
    simp [S.not_cross_self x]
  have hc1 : (W.erase x).card = k := by rw [card_erase_of_mem hx, hW]; rfl
  have hc2 : (W \ S.nbhd W x).card = k - d := by
    rw [card_sdiff_of_subset hnb, hcard_nb, hW]; omega
  have i1 := ih k (by omega) _ hc1
  have i2 := ih (k - d) (by omega) _ hc2
  have hdrop := H_drop m k d hdk
  have j2 : (2 : ℝ) ^ H m (k - d) ≤ (2 : ℝ) ^ H m k * (2 : ℝ) ^ (-(d * delta m k)) := by
    rw [← Real.rpow_add (by norm_num)]
    exact Real.rpow_le_rpow_of_exponent_le (by norm_num) (by linarith)
  have hHs : H m (k + 1) = H m k + delta m k := by unfold H; rw [sum_range_succ]
  have hpos : 0 < (2 : ℝ) ^ H m k := by positivity
  calc (S.ind W : ℝ) ≤ S.ind (W.erase x) + S.ind (W \ S.nbhd W x) := by
        exact_mod_cast S.ind_branch W x
    _ ≤ (2 : ℝ) ^ H m k + (2 : ℝ) ^ H m k * (2 : ℝ) ^ (-(d * delta m k)) := by linarith
    _ = (2 : ℝ) ^ H m k * (1 + (2 : ℝ) ^ (-(d * delta m k))) := by ring
    _ ≤ (2 : ℝ) ^ H m k * (2 : ℝ) ^ (delta m k) := mul_le_mul_of_nonneg_left hstep hpos.le
    _ = (2 : ℝ) ^ H m (k + 1) := by rw [hHs, Real.rpow_add (by norm_num)]

/-- **Counting bound**: a set of arcs on `m` vertices has at most `2 ^ (64 m)`
crossing-free subsets. -/
theorem ind_le (W : Finset A) : S.ind W ≤ 2 ^ (64 * Fintype.card V) := by
  rcases W.eq_empty_or_nonempty with rfl | ⟨a, ha⟩
  · rw [S.ind_empty]
    exact Nat.one_le_two_pow
  · have hm := S.card_pos_of_mem ha
    have h := S.ind_le_rpow W.card W rfl
    have h2 : (2 : ℝ) ^ H (Fintype.card V) W.card ≤ (2 : ℝ) ^ ((64 * Fintype.card V : ℕ) : ℝ) :=
      Real.rpow_le_rpow_of_exponent_le (by norm_num) (by push_cast; exact H_le _ _ hm)
    rw [Real.rpow_natCast] at h2
    exact_mod_cast h.trans h2

/-- The counting bound combined with `cone_count_le`: if the cone points `V` have integer curvatures
`2k - j v` (in units of `π / k`, with `0 < 2k - j v`) summing to `4k`, then every set of arcs
has at most `2 ^ (256 k)` crossing-free subsets. -/
theorem ind_le_of_curvature (k : ℕ) (j : V → ℕ) (hj : ∀ v, j v < 2 * k)
    (hgb : ∑ v, (2 * k - j v) = 4 * k) (W : Finset A) :
    S.ind W ≤ 2 ^ (256 * k) := by
  have hV : Fintype.card V ≤ 4 * k := by
    have := cone_count_le (univ : Finset V) k j (fun v _ => hj v) hgb
    simpa using this
  calc S.ind W ≤ 2 ^ (64 * Fintype.card V) := S.ind_le W
    _ ≤ 2 ^ (256 * k) := Nat.pow_le_pow_right (by norm_num) (by omega)

end ArcSystem
end AlexFormal
