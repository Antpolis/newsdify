import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  collectEnabledMenuEditorPanels as getEnabledMenuEditorPanels,
  type AdminUiModuleDefinition
} from "../src/ui/modules/registry.ts";
import { clearModules, moduleStore } from "../src/ui/modules/store.ts";
import {
  MAX_MENU_DEPTH,
  appendRootItem,
  canIndentItem,
  canMoveItemDown,
  canMoveItemUp,
  canOutdentItem,
  getMaxTreeDepth,
  indentItem,
  moveItemDown,
  moveItemUp,
  outdentItem,
  removeItemById,
  serializeMenuItems,
  slugifyMenuName,
  updateItemById,
  type EditableMenuItem
} from "../src/ui/utils/menu-tree.ts";

function makeItem(
  id: string,
  label: string,
  overrides: Partial<EditableMenuItem> = {}
): EditableMenuItem {
  return {
    id,
    label,
    type: "custom",
    url: `/${id}`,
    target: "_self",
    children: [],
    ...overrides
  };
}

describe("getEnabledMenuEditorPanels", () => {
  afterEach(() => {
    clearModules();
  });

  it("returns panels only for enabled modules sorted by order", () => {
    const DummyA = { name: "DummyA" };
    const DummyB = { name: "DummyB" };
    const DummyDisabled = { name: "DummyDisabled" };

    const modules: AdminUiModuleDefinition[] = [
      {
        id: "mod-b",
        menuEditorPanels: [{ id: "panel-b", title: "Panel B", component: DummyB, order: 20 }]
      },
      {
        id: "mod-a",
        menuEditorPanels: [{ id: "panel-a", title: "Panel A", component: DummyA, order: 5 }]
      },
      {
        id: "mod-off",
        menuEditorPanels: [
          { id: "panel-off", title: "Panel Off", component: DummyDisabled, order: 1 }
        ]
      }
    ];

    moduleStore.modules = [
      {
        id: "mod-a",
        name: "Mod A",
        description: "",
        enabled: true,
        source: "db",
        locked: false
      },
      {
        id: "mod-b",
        name: "Mod B",
        description: "",
        enabled: true,
        source: "db",
        locked: false
      },
      {
        id: "mod-off",
        name: "Mod Off",
        description: "",
        enabled: false,
        source: "default",
        locked: false
      }
    ];

    const panels = getEnabledMenuEditorPanels(modules);
    assert.equal(panels.length, 2);
    assert.equal(panels[0].id, "panel-a");
    assert.equal(panels[0].moduleId, "mod-a");
    assert.equal(panels[1].id, "panel-b");
    assert.equal(panels[1].moduleId, "mod-b");
  });

  it("returns empty array when no modules are enabled", () => {
    const modules: AdminUiModuleDefinition[] = [
      {
        id: "multilang",
        menuEditorPanels: [{ id: "lang", title: "Language", component: { name: "LangPanel" } }]
      }
    ];

    assert.deepEqual(getEnabledMenuEditorPanels(modules), []);
  });
});

describe("menu-tree helpers", () => {
  it("computes max tree depth accurately", () => {
    assert.equal(getMaxTreeDepth([]), 0);
    const tree = [
      makeItem("1", "L1", {
        children: [
          makeItem("2", "L2", {
            children: [makeItem("3", "L3")]
          })
        ]
      })
    ];
    assert.equal(getMaxTreeDepth(tree), 3);
  });

  it("moves items up and down within the same sibling list", () => {
    const tree = [makeItem("a", "A"), makeItem("b", "B"), makeItem("c", "C")];

    assert.equal(canMoveItemUp(tree, "a"), false);
    assert.equal(canMoveItemUp(tree, "b"), true);
    assert.equal(canMoveItemDown(tree, "c"), false);
    assert.equal(canMoveItemDown(tree, "b"), true);

    const movedUp = moveItemUp(tree, "b");
    assert.deepEqual(
      movedUp.map((i) => i.id),
      ["b", "a", "c"]
    );

    const movedDown = moveItemDown(movedUp, "b");
    assert.deepEqual(
      movedDown.map((i) => i.id),
      ["a", "b", "c"]
    );
  });

  it("indents and outdents items while enforcing MAX_MENU_DEPTH = 5", () => {
    assert.equal(MAX_MENU_DEPTH, 5);

    const tree: EditableMenuItem[] = [
      makeItem("l1", "L1", {
        children: [
          makeItem("l2", "L2", {
            children: [
              makeItem("l3", "L3", {
                children: [makeItem("l4-a", "L4 A"), makeItem("l4-b", "L4 B")]
              })
            ]
          })
        ]
      })
    ];

    // Indenting l4-b under l4-a places it at depth 5 -> allowed
    assert.equal(canIndentItem(tree, "l4-b"), true);
    const depth5Tree = indentItem(tree, "l4-b");
    assert.equal(getMaxTreeDepth(depth5Tree), 5);

    // Adding another sibling at depth 5 and trying to indent it -> depth 6 -> blocked
    const treeWithTwoAtDepth5: EditableMenuItem[] = [
      makeItem("l1", "L1", {
        children: [
          makeItem("l2", "L2", {
            children: [
              makeItem("l3", "L3", {
                children: [
                  makeItem("l4-a", "L4 A", {
                    children: [makeItem("l5-a", "L5 A"), makeItem("l5-b", "L5 B")]
                  })
                ]
              })
            ]
          })
        ]
      })
    ];
    assert.equal(canIndentItem(treeWithTwoAtDepth5, "l5-b"), false);
    assert.deepEqual(indentItem(treeWithTwoAtDepth5, "l5-b"), treeWithTwoAtDepth5);

    // Outdenting l4-b from depth 5 brings it back to depth 4
    assert.equal(canOutdentItem(depth5Tree, "l4-b"), true);
    assert.equal(canOutdentItem(depth5Tree, "l1"), false);
    const outdented = outdentItem(depth5Tree, "l4-b");
    assert.equal(getMaxTreeDepth(outdented), 4);
  });

  it("blocks indenting a subtree when its descendants would exceed depth 5", () => {
    const deepSubtree = makeItem("b1", "B1", {
      children: [
        makeItem("b2", "B2", {
          children: [
            makeItem("b3", "B3", {
              children: [
                makeItem("b4", "B4", {
                  children: [makeItem("b5", "B5")]
                })
              ]
            })
          ]
        })
      ]
    });
    const tree = [makeItem("a", "A"), deepSubtree];
    assert.equal(canIndentItem(tree, "b1"), false);
  });

  it("updates, appends, removes, and serializes items cleanly", () => {
    const base = appendRootItem(
      [],
      makeItem("1", "Home", { entityStatus: "deleted", resolvedUrl: "/old" })
    );
    const updated = updateItemById(base, "1", {
      label: "Updated Home",
      target: "_blank",
      cssClass: "nav-home"
    });
    assert.equal(updated[0].label, "Updated Home");
    assert.equal(updated[0].target, "_blank");

    const serialized = serializeMenuItems(updated);
    assert.deepEqual(serialized, [
      {
        id: "1",
        label: "Updated Home",
        type: "custom",
        url: "/1",
        target: "_blank",
        cssClass: "nav-home",
        children: []
      }
    ]);

    assert.deepEqual(removeItemById(updated, "1"), []);
  });

  it("slugifies menu names into URL-safe slugs", () => {
    assert.equal(slugifyMenuName("Main Navigation"), "main-navigation");
    assert.equal(slugifyMenuName("  Footer -- Links! 2027 "), "footer-links-2027");
  });
});
