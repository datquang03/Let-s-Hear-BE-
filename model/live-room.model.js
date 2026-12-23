import mongoose from "mongoose";

const {Schema} = mongoose;
const ttl = {type:Date, expires:0};
const presence = new Schema({
  _id: Schema.Types.ObjectId, // room id
  revision:Number, serial:Number, members:[String], expires:ttl,
  due:Date,
  leases:[new Schema({user:String,key:String,tab:String,state:String,until:Date},{_id:false})],
});
presence.index({due:1});
presence.index({"leases.key":1});
export const Presence = mongoose.model("RoomPresence",presence);

const budget = new Schema({ _id:String, count:Number, expires:ttl });
export const LiveBudget = mongoose.model("RoomLiveBudget",budget);

// One bounded rolling window per account, shared by all tabs and application instances.
const reactions = new Schema({
  _id:Schema.Types.ObjectId, serial:Number, expires:ttl,
  events:[new Schema({room:String,clientId:String,emoji:String,at:Number},{_id:false})],
});
export const ReactionWindow = mongoose.model("RoomReactionWindow",reactions);
