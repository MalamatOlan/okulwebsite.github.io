const animals = [
  { name: "Köpek", img: "🐕" },
  { name: "Kedi", img: "🐱" },
  { name: "Kuş", img: "🐦" },
  { name: "Tavşan", img: "🐰" },
  { name: "Ayı", img: "🐻" },
  { name: "Panda", img: "🐼" },
  { name: "Aslan", img: "🦁" },
  { name: "Kaplan", img: "🐯" },
  { name: "Kurt", img: "🐺" },
  { name: "Tilki", img: "🦊" },
  { name: "Panda", img: "🐼" },
  { name: "Zürafa", img: "🦒" },
  { name: "Fil", img: "🐘" },
  { name: "Maymun", img: "🐵" },
  { name: "Penguen", img: "🐧" },
  { name: "Kaplumbağa", img: "🐢" }
];

let selectedAnimal = animals[0];

function getAnimalSelector() {
  return `
    <div class="animal-selector">
      <label>Avatar</label>
      <div class="animal-grid" id="animal-grid">
        ${animals.map((a, i) => `
          <div class="animal-option ${i === 0 ? 'selected' : ''}" data-animal="${a.img}" data-name="${a.name}">
            <span class="animal-emoji">${a.img}</span>
            <span class="animal-name">${a.name}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}
