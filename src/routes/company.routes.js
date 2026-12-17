// src/routes/company.routes.js
import { Router } from "express";
import { changeCurrency, createItem, deleteItem, getCompanySetup, updateItem } from "../controllers/companySetupController.js";
import { getExchangeRate, listCurrencies } from "../controllers/exchangeRateController.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = Router();
const canEdit = requireRole("admin");

router.use(authenticate());

router.get("/", getCompanySetup);
router.get("/currencies", listCurrencies);
router.get("/exchange-rate", canEdit, getExchangeRate);
router.put("/currency", canEdit, changeCurrency);
router.post("/:kind", canEdit, createItem);
router.put("/:kind/:id", canEdit, updateItem);
router.delete("/:kind/:id", canEdit, deleteItem);

export default router;
