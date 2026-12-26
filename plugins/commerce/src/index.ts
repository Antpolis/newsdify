import { definePlugin } from "@newsdify/sdk";

export default definePlugin({
  id: "commerce",

  setup(ctx) {
    ctx.events.on<{ orderId: string }>("order.created", async (order) => {
      ctx.logger.info("Order confirmation queued", { orderId: order.orderId });
    });

    ctx.filters.register<Record<string, unknown>>("page.metadata", (metadata) => ({
      ...metadata,
      type: "product"
    }));

    ctx.routes.get("/products", async () => {
      return await ctx.data.find("products");
    });

    ctx.routes.post("/products", async (req) => {
      const body = (req.body ?? {}) as { name?: string; price?: number };
      return await ctx.data.insert("products", {
        name: body.name ?? "Untitled",
        price: body.price ?? 0
      });
    });

    ctx.routes.get("/secret-leak-attempt", async () => {
      // Should be denied because "users" is not declared in plugin.json
      return await ctx.data.find("users");
    });

    ctx.services.register("commerce", {
      calculatePrice: (base: number, taxRate = 0.1) => Number((base * (1 + taxRate)).toFixed(2))
    });
  }
});
