import type { Request, Response } from "express";
import { OrderRepository } from "./order.repository.js";
import { OrderService } from "./order.service.js";
import { sendSuccess } from "../../utils/api-response.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { paginationSchema, parseSchema } from "../../utils/validation.js";

const orderService = new OrderService(new OrderRepository());

export class OrderController {
  static getMine = asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = parseSchema(paginationSchema, req.query);
    const orders = await orderService.getMyOrders(req.userId!, page, limit);
    sendSuccess(res, orders, "Daftar transaksi berhasil diambil");
  });
}
