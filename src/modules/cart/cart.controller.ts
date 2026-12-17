import type { Request, Response } from "express";
import { CartRepository } from "./cart.repository.js";
import { CartService, cartRules } from "./cart.service.js";
import { sendSuccess } from "../../utils/api-response.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { formatRupiah } from "../../utils/currency.js";
import { NotificationRepository } from "../notification/notification.repository.js";
import { NotificationService } from "../notification/notification.service.js";

const notificationService = new NotificationService(new NotificationRepository());
const cartService = new CartService(new CartRepository(cartRules), notificationService);

export class CartController {
  static get = asyncHandler(async (req: Request, res: Response) => {
    const cart = await cartService.getCart(req.userId!);
    sendSuccess(res, cart, "Keranjang berhasil diambil");
  });

  static setItem = asyncHandler(async (req: Request, res: Response) => {
    const result = await cartService.setItem(req.userId!, req.body);
    sendSuccess(res, result, "Item keranjang dan reservasi tiket berhasil diperbarui");
  });

  static removeItem = asyncHandler(async (req: Request, res: Response) => {
    const ticketTypeId = BigInt(req.params.ticketTypeId as string);
    await cartService.removeItem(req.userId!, ticketTypeId);
    res.status(204).send();
  });

  static checkout = asyncHandler(async (req: Request, res: Response) => {
    const order = await cartService.checkout(req.userId!, req.body);
    sendSuccess(
      res,
      {
        ...order,
        subtotal_formatted: formatRupiah(order.subtotal),
        discount_formatted: formatRupiah(order.discount),
        service_fee_formatted: formatRupiah(order.service_fee),
        tax_formatted: formatRupiah(order.tax),
        total_formatted: formatRupiah(order.total),
      },
      "Order berhasil dibuat",
      201,
    );
  });
}
