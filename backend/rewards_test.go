package main

import "testing"

func TestPremiumRescueChance(t *testing.T) {
	rules := drawRules{SoftPityPack: 8, SoftPityStep: 1200, HardPityPack: 12}
	cases := map[int64]int64{1: 0, 7: 0, 8: 1200, 9: 2400, 10: 3600, 11: 4800, 12: 10000, 13: 10000}
	for next, expected := range cases {
		if got := rules.premiumRescueChance(next); got != expected {
			t.Errorf("pack %d: got %d basis points, want %d", next, got, expected)
		}
	}
}

func TestHardPityRescuesOnlySuperRareOrEpic(t *testing.T) {
	rules := drawRules{Weights: [6]int64{92910, 6200, 700, 180, 8, 2}, StepPacks: 25}
	common := Word{ID: 1, Rarity: "N"}
	epic := Word{ID: 2, Rarity: "SSR"}
	legendary := Word{ID: 3, Rarity: "UR"}
	secret := Word{ID: 4, Rarity: "LR"}
	pool := []Word{common, epic, legendary, secret}
	got, err := replaceWithPremium(pool, nil, rules, 0, 10000, common)
	if err != nil || got != epic {
		t.Fatalf("forced rescue: got %+v, error %v", got, err)
	}
	got, err = replaceWithPremium(pool, nil, rules, 0, 10000, legendary)
	if err != nil || got != legendary {
		t.Fatalf("natural legendary: got %+v, error %v", got, err)
	}
	got, err = replaceWithPremium([]Word{common, legendary}, nil, rules, 0, 10000, common)
	if err != nil || got != common {
		t.Fatalf("no eligible rescue card: got %+v, error %v", got, err)
	}
}
