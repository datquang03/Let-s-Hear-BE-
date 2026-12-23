import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import {registerPartition,closePartitions} from "../config/database-manager.js";

const slot=Number(process.argv[2]);
try {
  if (process.argv[3]!=="--writers-stopped" || !Number.isSafeInteger(slot) || slot<2)
    throw Error("Usage: node scripts/register-history.js 2 --writers-stopped");
  mongoose.set("autoIndex",false);
  mongoose.set("autoCreate",false);
  await connectDB();
  await registerPartition(slot);
  console.log("History slot verified:",slot,"Restart all application instances.");
} catch (error) {
  console.error("Registration failed:",error.name,error.code??"",error.name==="Error"?error.message:"Check URI, network access and database privileges.");
  process.exitCode=1;
} finally {
  await closePartitions();
  await mongoose.disconnect();
}
