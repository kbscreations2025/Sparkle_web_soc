const { ObjectId } = require("mongoose").Schema.Types;

/**
 * Whose a record is: the first fields of every schema that holds a person's
 * work. The name is copied from User.name, so a list can show who made what
 * without joining every row.
 */
module.exports = {
  tenantId: { type: ObjectId, ref: "Tenant", required: true },
  userId: { type: ObjectId, ref: "User", required: true },
  userName: { type: String, required: true, trim: true, maxlength: 200 },
};
