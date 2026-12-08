package main

import "strings"

// Keep upstream names intact; shorten administrative body suffixes for display.
func shortRegionName(name string) string {
	for _, suffix := range []string{"村民委员会", "村委会"} {
		if strings.HasSuffix(name, suffix) {
			base := strings.TrimSuffix(name, suffix)
			if base == "" {
				return name
			}
			if strings.HasSuffix(base, "村") {
				return base
			}
			return base + "村"
		}
	}
	for _, suffix := range []string{"居民委员会", "居委会"} {
		if strings.HasSuffix(name, suffix) {
			base := strings.TrimSuffix(name, suffix)
			if base != "" {
				return base
			}
		}
	}
	return name
}

func shortRegionPath(path string) string {
	parts := strings.Split(path, " / ")
	parts[len(parts)-1] = shortRegionName(parts[len(parts)-1])
	return strings.Join(parts, " / ")
}
