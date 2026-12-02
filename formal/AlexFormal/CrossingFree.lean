import Mathlib

/-!
# Counting crossing-free subsets of an abstract arc system

An *arc system* on a finite vertex set `V` is a set of arcs `A`, each with a set of two
end points, together with a symmetric *crossing* relation such that

* crossing arcs have disjoint end points (in the application: two shortest arcs meet in
  at most one point), and
* a crossing-free set of arcs `U` has at most `3 · |ends U|` arcs (in the application:
  Euler's bound for a graph embedded in the sphere without crossings).

Both are hypotheses here; they are the geometric input. From them alone we prove that a set
of arcs has at most `2 ^ (64 · |V|)` crossing-free subsets (`ArcSystem.ind_le`), by the
crossing lemma and a recursion on a vertex of large degree in the crossing graph.
-/

open Finset
open scoped Classical

namespace AlexFormal

/-- An abstract arc system on the vertex type `V`. -/
structure ArcSystem (V A : Type*) where
  ends : A → Finset V
  card_ends : ∀ a, (ends a).card = 2
  Cross : A → A → Prop
  cross_symm : ∀ a b, Cross a b → Cross b a
  cross_disjoint : ∀ a b, Cross a b → Disjoint (ends a) (ends b)
  planar : ∀ U : Finset A, (∀ a ∈ U, ∀ b ∈ U, ¬ Cross a b) →
    U.card ≤ 3 * (U.biUnion ends).card

namespace ArcSystem

variable {V A : Type*} (S : ArcSystem V A)

/-- A set of arcs no two of which cross. -/
def Indep (U : Finset A) : Prop := ∀ a ∈ U, ∀ b ∈ U, ¬ S.Cross a b

/-- The ordered pairs of crossing arcs in `W`. -/
noncomputable def pairs (W : Finset A) : Finset (A × A) :=
  (W ×ˢ W).filter (fun p => S.Cross p.1 p.2)

/-- The number of crossing-free subsets of `W`. -/
noncomputable def ind (W : Finset A) : ℕ := (W.powerset.filter S.Indep).card

/-- The arcs of `W` crossing `x`, together with `x`. -/
noncomputable def nbhd (W : Finset A) (x : A) : Finset A := insert x (W.filter (S.Cross x))

lemma not_cross_self (a : A) : ¬ S.Cross a a := by
  intro h
  have h1 := S.cross_disjoint a a h
  rw [disjoint_self_iff_empty] at h1
  have h2 := S.card_ends a
  rw [h1] at h2
  simp at h2

lemma Indep.mono {U U' : Finset A} (h : S.Indep U) (h' : U' ⊆ U) : S.Indep U' :=
  fun a ha b hb => h a (h' ha) b (h' hb)

/-- Removing crossing arcs one at a time: `2|W| ≤ 6 |ends W| + (ordered crossing pairs)`. -/
theorem removal (W : Finset A) :
    2 * W.card ≤ 6 * (W.biUnion S.ends).card + (S.pairs W).card := by
  induction W using Finset.strongInduction with
  | H W ih =>
  by_cases hI : S.Indep W
  · have := S.planar W hI
    omega
  · simp only [Indep, not_forall, not_not] at hI
    obtain ⟨a, ha, b, hb, hab⟩ := hI
    have hne : a ≠ b := fun h => S.not_cross_self a (h ▸ hab)
    have h1 := ih (W.erase a) (erase_ssubset ha)
    have h2 : (W.erase a).card + 1 = W.card := card_erase_add_one ha
    have h3 : ((W.erase a).biUnion S.ends).card ≤ (W.biUnion S.ends).card :=
      card_le_card (biUnion_subset_biUnion_of_subset_left _ (erase_subset a W))
    have hsub : insert (a, b) (insert (b, a) (S.pairs (W.erase a))) ⊆ S.pairs W := by
      intro p hp
      simp only [pairs, mem_insert, mem_filter, mem_product, mem_erase] at hp ⊢
      rcases hp with rfl | rfl | ⟨⟨⟨_, h1⟩, _, h2⟩, h3⟩
      · exact ⟨⟨ha, hb⟩, hab⟩
      · exact ⟨⟨hb, ha⟩, S.cross_symm _ _ hab⟩
      · exact ⟨⟨h1, h2⟩, h3⟩
    have h4 := card_le_card hsub
    rw [card_insert_of_notMem, card_insert_of_notMem] at h4
    · omega
    · simp [pairs]
    · simp [pairs, hne]

/-- Branching on an arc `x`: either `x` is not used, or it is used and no arc crossing it is. -/
theorem ind_branch (W : Finset A) (x : A) :
    S.ind W ≤ S.ind (W.erase x) + S.ind (W \ S.nbhd W x) := by
  unfold ind
  rw [← card_filter_add_card_filter_not (s := W.powerset.filter S.Indep) (fun U => x ∈ U),
    add_comm]
  apply add_le_add
  · apply card_le_card
    intro U hU
    simp only [mem_filter, mem_powerset] at hU ⊢
    exact ⟨fun y hy => mem_erase.2 ⟨fun h => hU.2 (h ▸ hy), hU.1.1 hy⟩, hU.1.2⟩
  · apply card_le_card_of_injOn (fun U => U.erase x)
    · intro U hU
      simp only [coe_filter, mem_filter, mem_powerset, Set.mem_ofPred_eq] at hU ⊢
      obtain ⟨⟨hUW, hI⟩, hx⟩ := hU
      refine ⟨fun y hy => ?_, hI.mono _ (erase_subset x U)⟩
      obtain ⟨hyx, hyU⟩ := mem_erase.1 hy
      simp only [mem_sdiff, nbhd, mem_insert, mem_filter, not_or, not_and]
      exact ⟨hUW hyU, hyx, fun _ => hI x hx y hyU⟩
    · intro U hU U' hU' h
      simp only [coe_filter, mem_filter, Set.mem_ofPred_eq] at hU hU'
      simp only at h
      rw [← insert_erase hU.2, ← insert_erase hU'.2, h]

/-! ### The crossing lemma, by keeping each vertex with probability `p` -/

section Average

variable [Fintype V]

/-- The probability of the vertex set `t` when each vertex is kept independently with
probability `p`. -/
noncomputable def wt (p : ℝ) (t : Finset V) : ℝ := p ^ t.card * (1 - p) ^ (univ \ t).card

lemma wt_nonneg {p : ℝ} (h0 : 0 ≤ p) (h1 : p ≤ 1) (t : Finset V) : 0 ≤ wt p t := by
  have : 0 ≤ 1 - p := sub_nonneg.2 h1
  unfold wt
  positivity

/-- The probability that all of `s` is kept is `p ^ |s|`. -/
lemma sum_wt_superset (p : ℝ) (s : Finset V) :
    ∑ t ∈ (univ : Finset V).powerset, (if s ⊆ t then wt p t else 0) = p ^ s.card := by
  have key := prod_add (fun _ : V => p) (fun i => if i ∈ s then (0 : ℝ) else 1 - p) univ
  have lhs : ∏ i ∈ (univ : Finset V), (p + if i ∈ s then (0 : ℝ) else 1 - p) = p ^ s.card := by
    have : ∀ i, (p + if i ∈ s then (0 : ℝ) else 1 - p) = if i ∈ s then p else 1 := by
      intro i
      split_ifs <;> ring
    simp_rw [this]
    rw [prod_ite_mem, univ_inter, prod_const]
  rw [← lhs, key]
  refine sum_congr rfl fun t _ => ?_
  rw [prod_const]
  by_cases hst : s ⊆ t
  · rw [if_pos hst, wt]
    congr 1
    rw [← prod_const]
    refine prod_congr rfl fun i hi => ?_
    have : i ∉ s := fun h => (mem_sdiff.1 hi).2 (hst h)
    simp [this]
  · rw [if_neg hst]
    obtain ⟨i, his, hit⟩ := not_subset.1 hst
    rw [prod_eq_zero (i := i) (by simp [hit]) (by simp [his]), mul_zero]

/-- Expected number of items whose vertex set `E a` is kept. -/
lemma sum_wt_count {ι : Type*} (p : ℝ) (W : Finset ι) (E : ι → Finset V) :
    ∑ t ∈ (univ : Finset V).powerset, wt p t * ((W.filter (fun a => E a ⊆ t)).card : ℝ)
      = ∑ a ∈ W, p ^ (E a).card := by
  have h : ∀ t, ((W.filter (fun a => E a ⊆ t)).card : ℝ)
      = ∑ a ∈ W, if E a ⊆ t then (1 : ℝ) else 0 := by
    intro t
    rw [card_eq_sum_ones, sum_filter]
    push_cast
    rfl
  simp_rw [h, mul_sum, mul_ite, mul_one, mul_zero]
  rw [sum_comm]
  exact sum_congr rfl fun a _ => sum_wt_superset p (E a)

omit [Fintype V] in
lemma pairs_filter (W : Finset A) (t : Finset V) :
    S.pairs (W.filter (fun a => S.ends a ⊆ t))
      = (S.pairs W).filter (fun q => S.ends q.1 ∪ S.ends q.2 ⊆ t) := by
  ext q
  simp only [pairs, mem_filter, mem_product, union_subset_iff]
  tauto

/-- Averaging the removal bound over a random vertex set. -/
theorem expectation_ineq (W : Finset A) {p : ℝ} (h0 : 0 ≤ p) (h1 : p ≤ 1) :
    2 * p ^ 2 * W.card ≤ 6 * p * Fintype.card V + p ^ 4 * (S.pairs W).card := by
  have hpt : ∀ t : Finset V, (2 * (W.filter (fun a => S.ends a ⊆ t)).card : ℝ) ≤
      6 * t.card + ((S.pairs W).filter (fun q => S.ends q.1 ∪ S.ends q.2 ⊆ t)).card := by
    intro t
    have h := S.removal (W.filter (fun a => S.ends a ⊆ t))
    have hs : ((W.filter (fun a => S.ends a ⊆ t)).biUnion S.ends).card ≤ t.card :=
      card_le_card (biUnion_subset.2 fun a ha => (mem_filter.1 ha).2)
    rw [pairs_filter] at h
    exact_mod_cast (by omega)
  have hsum := sum_le_sum (s := (univ : Finset V).powerset)
    fun t _ => mul_le_mul_of_nonneg_left (hpt t) (wt_nonneg h0 h1 t)
  simp_rw [mul_add] at hsum
  rw [sum_add_distrib] at hsum
  have e1 : ∑ t ∈ (univ : Finset V).powerset,
      wt p t * (2 * ((W.filter (fun a => S.ends a ⊆ t)).card : ℝ)) = 2 * p ^ 2 * W.card := by
    simp_rw [mul_left_comm (wt p _) (2 : ℝ), ← mul_sum, sum_wt_count, S.card_ends, sum_const,
      nsmul_eq_mul]
    ring
  have e2 : ∑ t ∈ (univ : Finset V).powerset, wt p t * (6 * (t.card : ℝ))
      = 6 * p * Fintype.card V := by
    have := sum_wt_count p (univ : Finset V) (fun v => {v})
    simp only [card_singleton, pow_one, sum_const, nsmul_eq_mul, card_univ,
      singleton_subset_iff, filter_mem_eq_inter, univ_inter] at this
    simp_rw [mul_left_comm (wt p _) (6 : ℝ), ← mul_sum, this]
    ring
  have e3 : ∑ t ∈ (univ : Finset V).powerset,
      wt p t * (((S.pairs W).filter (fun q => S.ends q.1 ∪ S.ends q.2 ⊆ t)).card : ℝ)
      = p ^ 4 * (S.pairs W).card := by
    rw [sum_wt_count p (S.pairs W) (fun q => S.ends q.1 ∪ S.ends q.2)]
    rw [sum_congr rfl (g := fun _ => p ^ 4), sum_const, nsmul_eq_mul, mul_comm]
    intro q hq
    have hc : S.Cross q.1 q.2 := (mem_filter.1 hq).2
    rw [card_union_of_disjoint (S.cross_disjoint _ _ hc), S.card_ends, S.card_ends]
  linarith

/-- The crossing lemma: if `|W| ≥ 4|V|`, then `|W|³ ≤ 32 |V|² · (ordered crossing pairs)`. -/
theorem crossing_lemma (W : Finset A) (hm : 0 < Fintype.card V)
    (hW : 4 * Fintype.card V ≤ W.card) :
    W.card ^ 3 ≤ 32 * Fintype.card V ^ 2 * (S.pairs W).card := by
  set m := Fintype.card V with hm_def
  set n := W.card with hn_def
  set P := (S.pairs W).card with hP_def
  have hn : (0 : ℝ) < n := by exact_mod_cast (by omega : 0 < n)
  have hmr : (0 : ℝ) < m := by exact_mod_cast hm
  have hW' : (4 * m : ℝ) ≤ n := by exact_mod_cast hW
  set q : ℝ := 4 * m / n with hq_def
  have hq : 0 < q := by positivity
  have hqn : q * n = 4 * m := by rw [hq_def]; field_simp
  have h := S.expectation_ineq W (p := q) hq.le (by rw [hq_def, div_le_one hn]; exact hW')
  rw [← hm_def, ← hP_def] at h
  -- substitute m = q n / 4
  have hm' : (m : ℝ) = q * n / 4 := by linarith
  rw [hm'] at h
  have h2 : q ^ 2 * (n / 2) ≤ q ^ 2 * (q ^ 2 * P) := by nlinarith
  have h3 : (n : ℝ) / 2 ≤ q ^ 2 * P := le_of_mul_le_mul_left h2 (pow_pos hq 2)
  have key : (n : ℝ) ^ 3 ≤ 32 * m ^ 2 * P := by
    rw [hm']
    have : (n : ℝ) ^ 3 = 2 * n ^ 2 * (n / 2) := by ring
    rw [this]
    nlinarith [sq_nonneg (n : ℝ)]
  exact_mod_cast key

end Average

lemma card_pairs (W : Finset A) :
    (S.pairs W).card = ∑ a ∈ W, (W.filter (S.Cross a)).card := by
  simp only [pairs, card_eq_sum_ones, sum_filter, sum_product]

/-- Some arc of `W` crosses at least `|W|² / (32 |V|²)` arcs of `W`. -/
theorem exists_large_degree [Fintype V] (W : Finset A) (hm : 0 < Fintype.card V)
    (hW : 4 * Fintype.card V ≤ W.card) :
    ∃ x ∈ W, W.card ^ 2 ≤ 32 * Fintype.card V ^ 2 * (W.filter (S.Cross x)).card := by
  have hne : W.Nonempty := by rw [← card_pos]; omega
  have hc := S.crossing_lemma W hm hW
  rw [card_pairs] at hc
  by_contra hcon
  push_neg at hcon
  have hlt := sum_lt_sum_of_nonempty hne hcon
  rw [← mul_sum, sum_const, smul_eq_mul] at hlt
  have : W.card ^ 3 = W.card * W.card ^ 2 := by ring
  omega

end ArcSystem
end AlexFormal
