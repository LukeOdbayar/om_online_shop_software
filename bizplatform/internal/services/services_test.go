package services

import (
	"strings"
	"testing"
)

func TestServiceInput(t *testing.T) {
	good := func() serviceInput {
		return serviceInput{Name: " Camera install ", Kind: "unit", Price: 45000, Unit: "camera", WarrantyMonths: 6,
			Steps: []string{" Run  the\ncables ", "", "  "}}
	}
	in := good()
	if err := in.check(); err != nil {
		t.Fatal(err)
	}
	if in.Name != "Camera install" || len(in.Steps) != 1 || in.Steps[0] != "Run the cables" {
		t.Errorf("not cleaned: %+v", in)
	}
	in = good()
	in.Kind = "fixed"
	if err := in.check(); err != nil || in.Unit != "" {
		t.Errorf("a fixed price has no unit: %q, %v", in.Unit, err)
	}
	for name, change := range map[string]func(*serviceInput){
		"no name":      func(in *serviceInput) { in.Name = "  " },
		"bad kind":     func(in *serviceInput) { in.Kind = "hour" },
		"no unit":      func(in *serviceInput) { in.Unit = "" },
		"price 0":      func(in *serviceInput) { in.Price = 0 },
		"bad warranty": func(in *serviceInput) { in.WarrantyMonths = 2 },
		"many steps":   func(in *serviceInput) { in.Steps = strings.Split(strings.Repeat("x ", 51), " ") },
	} {
		in := good()
		change(&in)
		if in.check() == nil {
			t.Errorf("%s: should be refused", name)
		}
	}
}
