const qabilaPreviewProducts = [
  { slug: "premium-tea", name: "Qabila Premium Tea", description: "Premium tea from the Qabila collection.", image: "/images/bestseller-premium-tea.jpeg" },
  { slug: "acacia-honey", name: "Qabila Acacia Honey", description: "Acacia honey from the Qabila collection.", image: "/images/bestseller-acacia-honey.jpeg" },
  { slug: "masala-chai", name: "Qabila Masala Chai Tea", description: "Masala chai from the Qabila collection.", image: "/images/bestseller-masala-chai.jpeg" },
  { slug: "forest-honey", name: "Raw Forest Honey", description: "Raw forest honey from the collection.", image: "/images/bestseller-forest-honey.jpeg" },
  { slug: "royal-tea", name: "Qabila Royal Tea", description: "A robust CTC tea blend with green cardamom, rose petal, cinnamon, ginger and fennel.", ingredients: ["CTC Tea", "Green Cardamom Powder", "Rose Petal", "Cinnamon Powder", "Ginger Powder", "Fennel Powder"], image: "/images/qabila-tea-packaging.jpeg" },
  { slug: "honey", name: "Qabila Honey", description: "Honey presented in a Qabila jar.", image: "/images/qabila-honey-jar.jpeg" },
].map((product) => ({
  ...product,
  ingredients: product.ingredients || [],
  active: true,
  variants: [{ id: null, label: "Details unavailable", sku: "", price: null, mrp: null, taxPercent: null, stock: 0, active: false, available: false }],
}));
