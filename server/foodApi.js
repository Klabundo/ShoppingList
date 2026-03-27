const axios = require('axios');

/**
 * Interface for fetching product details from a food API.
 * Currently configured with a placeholder for Norish.
 */
class ShoppingAPI {
  constructor() {
    // Read from env or define constants
    this.API_KEY = process.env.NORISH_API_KEY || 'dummy_key';
    this.BASE_URL = process.env.NORISH_BASE_URL || 'https://api.norish.io/v1';
    this.USE_API = process.env.USE_FOOD_API === 'true'; // Enable when ready
  }

  /**
   * Look up a product by name.
   * Returns metadata such as category, zone, barcode, etc.
   */
  async lookupProduct(productName) {
    if (!this.USE_API) {
      return null; // Fallback to AI / local logic if API is disabled
    }

    try {
      // Example implementation for Norish or similar API
      const response = await axios.get(`${this.BASE_URL}/products/search`, {
        params: { q: productName },
        headers: {
          'Authorization': `Bearer ${this.API_KEY}`
        }
      });

      if (response.data && response.data.results && response.data.results.length > 0) {
        const product = response.data.results[0];
        return {
          category: product.category || null,
          zone: product.supermarket_zone || null,
          barcode: product.barcode || null,
          raw: product
        };
      }
      return null;
    } catch (error) {
      console.error(`[FoodAPI] Failed to fetch product info for "${productName}":`, error.message);
      return null;
    }
  }
}

module.exports = new ShoppingAPI();
