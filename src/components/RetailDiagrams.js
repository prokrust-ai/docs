import React from 'react';
import styles from './RetailDiagrams.module.css';

export function PurchasesDiagram() {
  return (
    <figure
      className={styles.figure}
      role="img"
      aria-label="The first GNN layer passes product categories from inventory items to order items.
        The second layer passes the order information to the customers.
        Maya bought two sweaters, one for $40 and one for $60.
        Leo bought two pairs of jeans, one for $40 and one for $60.">
      <div className={styles.purchases}>
        <div className={styles.inventory}>
          <strong>Inventory items</strong>
          <span>Sweater</span>
          <span>Sweater</span>
          <span>Jeans</span>
          <span>Jeans</span>
        </div>
        <div className={styles.items}>
          <strong>Order items</strong>
          <span>$40</span>
          <span>$60</span>
          <span>$40</span>
          <span>$60</span>
        </div>
        <div className={styles.customers}>
          <strong>Customers</strong>
          <span>Maya</span>
          <span>Leo</span>
        </div>
      </div>
    </figure>
  );
}

function LineDiagram({label, line, parentKey, parent, product, customer, linkCustomer}) {
  return (
    <figure className={styles.figure} role="img" aria-label={label}>
      <div className={styles.relations}>
        <div className={styles.line}>{line}</div>
        <span className={styles.key}>{parentKey}</span>
        <span className={styles.key}>product_id</span>
        <span className={styles.key}>customer_id</span>
        <div className={styles.parent}>{parent}</div>
        <div className={styles.product}>{product}</div>
        <div className={styles.customer}>{customer}</div>
        {linkCustomer && <span className={styles.customerLink}><span>customer_id</span></span>}
      </div>
    </figure>
  );
}

export function InvoiceLineDiagram({detail, linkCustomer = false}) {
  const label = 'One invoice line for 30 red bags links to invoice 36447 through invoice_id, ' +
    'product 149 through product_id and customer 4472 through customer_id.';
  return (
    <LineDiagram
      label={linkCustomer ? label + ' The invoice also links to the customer through customer_id.' : label}
      line={<>Invoice line <small>{detail}</small></>}
      parentKey="invoice_id"
      parent={<span>Invoice 36447</span>}
      product={<span>Product 149</span>}
      customer={<span>Customer 4472</span>}
      linkCustomer={linkCustomer}
    />
  );
}

export function PqlDiagram() {
  return (
    <LineDiagram
      label="The invoice_lines table links to orders through order_id, products through product_id
        and customers through customer_id. The orders table also links to customers through customer_id."
      line={<samp>invoice_lines</samp>}
      parentKey="order_id"
      parent={<samp>orders</samp>}
      product={<samp>products</samp>}
      customer={<samp>customers</samp>}
      linkCustomer
    />
  );
}
