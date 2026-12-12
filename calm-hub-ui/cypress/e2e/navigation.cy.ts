import { namespaces } from "../fixtures/constants.js";
import { stubHub, stubResource } from "../support/hub-stubs.js";

describe('Navigation menu on a narrow screen', () => {
  beforeEach(() => {
    stubHub()
  })

  it('opens above the Explore panel and goes to the chosen page', () => {
    cy.viewport(390, 844)
    cy.visit(`/#/namespace/${namespaces[0]}`);
    cy.findByRole("button", { name: "Close navigation" }).should("be.visible");

    cy.findByRole("button", { name: "Open menu" }).click();
    // click() fails if another element covers the link.
    cy.findByRole("link", { name: "Home" }).click();

    cy.location("hash").should("eq", "#/");
    cy.findByLabelText("Search the architecture catalogue").should("be.visible");
    cy.findByRole("link", { name: "Home" }).should("not.exist");
  })

  it('is modal: a click outside it only closes it', () => {
    cy.viewport(390, 844)
    cy.visit(`/#/namespace/${namespaces[0]}`);
    cy.get("html").invoke("attr", "data-theme").then((theme) => {
      cy.findByRole("button", { name: "Open menu" }).click();
      cy.focused().should("have.attr", "aria-label", "Close menu");

      // A click where the theme toggle shows lands on the backdrop.
      cy.findByRole("button", { name: /^Switch to/ }).then(($toggle) => {
        const box = $toggle[0].getBoundingClientRect();
        cy.get("body").click(box.x + box.width / 2, box.y + box.height / 2);
      });
      cy.findByRole("dialog", { name: "Menu" }).should("not.exist");
      cy.get("html").should("have.attr", "data-theme", theme);
      cy.focused().should("have.attr", "aria-label", "Open menu");
    });
  })
})

describe('Inspector edge handle', () => {
  it('keeps decorator controls clickable and retains their state across inspector visits', () => {
    stubHub();
    stubResource({ namespace: "finos", type: "architectures", id: "1", name: "Three tier", versions: { "1.0.0": "three-tier-calm.json" } });
    cy.intercept("/api/calm/namespaces/finos/decorators/values*", {
      values: [{ uniqueId: "deployment-1", type: "deployment", appliesTo: ["web-client"], data: { status: "failed", "start-time": "2026-12-01T10:00:00Z" } }],
    });
    cy.intercept("GET", "/api/calm/extensions", {
      values: [{
        id: "deployment", name: "Deployments", builtIn: true, hubApi: 0, routes: [],
        contributes: { "decorator-views": [{ id: "deployment", match: { type: "deployment" }, label: "Deployments", overlay: { status: "/status", map: { failed: "error" }, default: "info" } }] },
      }],
    });
    cy.viewport(390, 844);
    cy.visit("/#/finos/architectures/1/1.0.0?exact=1");

    cy.findByRole("button", { name: /^Overlays/ }).click().should("have.attr", "aria-expanded", "true");
    cy.findByRole("checkbox", { name: /Deployments/ }).uncheck().should("not.be.checked");
    cy.findByRole("dialog", { name: "Inspector" }).should("not.exist");
    cy.get(".react-flow").then(([canvas]) => {
      cy.findByRole("button", { name: "Details & extensions" }).should(([handle]) => {
        expect(handle.getBoundingClientRect().left).to.be.at.least(canvas.getBoundingClientRect().right - 1);
      });
    });
    cy.findByRole("button", { name: "Details & extensions" }).click();
    cy.findByRole("dialog", { name: "Inspector" }).findByRole("button", { name: "Back to diagram" }).click();
    cy.focused().should("contain.text", "Details & extensions");
    cy.findByRole("checkbox", { name: /Deployments/ }).should("not.be.checked");
  });
});

describe('Navbar brand', () => {
  it('keeps the longest names inside the centre of the navbar on a 1024px screen', () => {
    stubHub({
      uiConfig: {
        environment: { name: "Production", colour: "warning" },
        branding: {
          organisationName: "W".repeat(64),
          applicationName: "Architecture Hub",
          logo: { light: "/api/calm/ui/branding/logo/light" },
        },
      },
    })
    cy.intercept("/api/calm/ui/branding/logo/light", {
      headers: { "content-type": "image/svg+xml" },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#0f766e"/></svg>',
    })
    cy.viewport(1024, 768)
    cy.visit(`/#/namespace/${namespaces[0]}`);
    cy.get("[data-testid=brand-lockup] img").should("be.visible");

    cy.get(".navbar").then(([navbar]) => {
      const link = navbar.querySelector(".navbar-center a")!.getBoundingClientRect();
      const start = navbar.querySelector(".navbar-start")!.getBoundingClientRect();
      const end = navbar.querySelector(".navbar-end")!.getBoundingClientRect();
      expect(navbar.scrollWidth, "navbar scroll width").to.be.at.most(navbar.clientWidth);
      expect(link.left, "brand left edge").to.be.at.least(start.right);
      expect(link.right, "brand right edge").to.be.at.most(end.left);
    });
  })
})
