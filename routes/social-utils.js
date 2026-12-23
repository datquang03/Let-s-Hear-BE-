import mongoose from "mongoose";

export function check(condition, message = "Dữ liệu không hợp lệ", status = 400, apiCode) {
  if (!condition) throw Object.assign(new Error(message), { httpStatus: status, apiCode });
}
export function id(value) {
  check(typeof value === "string" && mongoose.isObjectIdOrHexString(value), "ID không hợp lệ");
  return new mongoose.Types.ObjectId(value);
}
export function paging(req) {
  const { page = 1, limit = 20 } = req.query;
  check(Number.isInteger(+page) && +page >= 1 && +page <= 1000000 &&
    Number.isInteger(+limit) && +limit >= 1 && +limit <= 50);
  return { page: +page, limit: +limit, skip: (page - 1) * limit };
}
export async function list(req, res, query, sort = { createdAt: -1, _id: -1 }) {
  const { page, limit, skip } = paging(req);
  const [data, total] = await Promise.all([
    query.sort(sort).skip(skip).limit(limit).lean(),
    query.model.countDocuments(query.getFilter()),
  ]);
  res.json({ data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}
export function errors(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.httpStatus) return res.status(error.httpStatus).json({ message: error.message, code: error.apiCode });
  if (error.code === 11000 || error.name === "VersionError")
    return res.status(409).json({ message: "Dữ liệu đã thay đổi, hãy tải lại" });
  if (["CastError", "ValidationError"].includes(error.name))
    return res.status(400).json({ message: "Dữ liệu không hợp lệ" });
  console.error("Lỗi API", error.name);
  res.status(500).json({ message: "Không thể xử lý yêu cầu" });
}
