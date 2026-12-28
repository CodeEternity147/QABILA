(function (root, factory) {
  const combo = factory();
  if (typeof module === "object" && module.exports) module.exports = combo;
  else root.QabilaCombo = combo;
})(typeof globalThis === "object" ? globalThis : this, function () {
  function calculateComboDiscount(lines) {
    const discounts = lines.map(() => 0);
    const groups = { "royal-tea": [], honey: [] };
    lines.forEach((line, index) => {
      if (Object.hasOwn(groups, line.slug)) {
        groups[line.slug].push({ ...line, index, remaining: line.quantity });
      }
    });
    for (const group of Object.values(groups)) group.sort((a, b) => a.variantId - b.variantId);

    let teaIndex = 0;
    let honeyIndex = 0;
    let pairs = 0;
    while (teaIndex < groups["royal-tea"].length && honeyIndex < groups.honey.length) {
      const tea = groups["royal-tea"][teaIndex];
      const honey = groups.honey[honeyIndex];
      const quantity = Math.min(tea.remaining, honey.remaining);
      const pairDiscount = Math.round((tea.unitPrice + honey.unitPrice) / 5);
      const teaDiscount = Math.round(tea.unitPrice / 5);
      discounts[tea.index] += teaDiscount * quantity;
      discounts[honey.index] += (pairDiscount - teaDiscount) * quantity;
      pairs += quantity;
      tea.remaining -= quantity;
      honey.remaining -= quantity;
      if (!tea.remaining) teaIndex++;
      if (!honey.remaining) honeyIndex++;
    }
    return { discounts, pairs };
  }

  return { calculateComboDiscount };
});
