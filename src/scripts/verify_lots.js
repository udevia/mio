const { MongoClient } = require('mongodb');
require('dotenv').config();
const client = new MongoClient(process.env.MONGODB_URI);
client.connect().then(async () => {
  const count = await client.db().collection('inventory-lots').countDocuments({});
  console.log('COUNT_RESULTS:' + count);
  process.exit(0);
});
