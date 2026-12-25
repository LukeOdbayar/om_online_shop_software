package returns

import "testing"

const someID = "11111111-2222-3333-4444-555555555555"

func TestTakeInInput(t *testing.T) {
	good := func() takeInInput {
		return takeInInput{CustomerName: " Bold ", CustomerPhone: "9911 22-33", ItemName: " Printer ", ProblemType: "slow",
			LeftWithUs: []string{"cable", "box", "box"}}
	}
	in := good()
	if err := in.check(); err != nil {
		t.Fatal(err)
	}
	if in.CustomerName != "Bold" || in.CustomerPhone != "99112233" || in.ItemName != "Printer" || len(in.LeftWithUs) != 2 {
		t.Errorf("not cleaned: %+v", in)
	}
	bought := takeInInput{SaleItemID: someID, ProblemType: "noise"} // the receipt knows the item and the customer
	if err := bought.check(); err != nil {
		t.Error(err)
	}
	for name, change := range map[string]func(*takeInInput){
		"no name":            func(in *takeInInput) { in.CustomerName = " " },
		"no phone":           func(in *takeInInput) { in.CustomerPhone = "" },
		"short phone":        func(in *takeInInput) { in.CustomerPhone = "9911223" },
		"no item":            func(in *takeInInput) { in.ItemName = "" },
		"no problem":         func(in *takeInInput) { in.ProblemType = "" },
		"other, not written": func(in *takeInInput) { in.ProblemType = "other" },
		"unknown thing left": func(in *takeInInput) { in.LeftWithUs = []string{"box", "dog"} },
		"bad sale line":      func(in *takeInInput) { in.SaleItemID = "x" },
	} {
		in := good()
		change(&in)
		if in.check() == nil {
			t.Errorf("%s: should be refused", name)
		}
	}
}

func TestDecision(t *testing.T) {
	for _, d := range []decision{
		{Outcome: "repair"}, {Outcome: "repair", PartsCost: 5000}, {Outcome: "cantfix"}, {Outcome: "swap"},
		{Outcome: "refund", RefundAmount: 1, AccountID: someID}, {Outcome: "paid", RepairPrice: 1}, {Outcome: "china", ChinaStoreID: someID},
	} {
		if err := d.check(); err != nil {
			t.Errorf("%+v: %v", d, err)
		}
	}
	for _, d := range []decision{
		{}, {Outcome: "gift"}, {Outcome: "repair", PartsCost: -1}, {Outcome: "refund", AccountID: someID},
		{Outcome: "refund", RefundAmount: 5}, {Outcome: "paid"}, {Outcome: "china"},
	} {
		if d.check() == nil {
			t.Errorf("%+v: should be refused", d)
		}
	}
}
