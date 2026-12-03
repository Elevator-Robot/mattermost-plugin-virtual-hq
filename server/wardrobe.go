package main

import "slices"

func wardrobe(s Settings) map[string][]int {
	options := map[string][]int{
		"skin": {0, 1, 2, 3, 4, 5}, "hair": {0, 1, 2, 3},
		"hair_color": {0, 1, 2, 3, 4, 5}, "shirt": {0, 1, 2, 3, 4, 5, 6, 7}, "style": {0, 1, 2},
	}
	for key, values := range s.Wardrobe {
		options[key] = values
	}
	return options
}

func effectiveAvatar(a Avatar, s Settings) Avatar {
	for key, options := range wardrobe(s) {
		if len(options) == 0 {
			continue
		}
		var field *int
		switch key {
		case "skin":
			field = &a.Skin
		case "hair":
			field = &a.Hair
		case "hair_color":
			field = &a.HairColor
		case "shirt":
			field = &a.Shirt
		case "style":
			field = &a.Style
		}
		if field != nil && !slices.Contains(options, *field) {
			*field = options[0]
		}
	}
	if !slices.Contains(s.Accessories, a.Accessory) {
		a.Accessory = 0
	}
	return a
}
