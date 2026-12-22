import React from 'react';
import styles from './ArchitectureDiagram.module.css';

export default function ArchitectureDiagram() {
  return (
    <figure
      className={styles.figure}
      role="img"
      aria-label="In the system namespace, connector controllers, the Prokrust Operator and the Web API
        use the Kubernetes API to manage workspace resources. The Operator reads and publishes artifacts.
        The Web API reads results. In the workspace namespace, connector runtimes read from data sources
        and stage data in the artifact store. Workflows and Ballista read and write artifacts.
        The optional model server loads a model and graph snapshot from the store.">
      <div className={styles.diagram}>
        <div className={styles.link} />
        <div className={styles.api}>Kubernetes API</div>

        <div className={styles.system}>
          <strong>System namespace</strong>
          <span className={styles.controllers}>Connector controllers</span>
          <span className={styles.operator}>Prokrust Operator</span>
          <span className={styles.web}>Web API</span>
        </div>
        <div className={styles.down}>
          <span>Read and publish</span>
          <span>Read results</span>
        </div>

        <div className={styles.storage}>
          <span className={styles.sources}>Data sources</span>
          <span className={styles.store}>Artifact store</span>
        </div>

        <div className={styles.up}>
          <span>Read</span>
          <span>Stage</span>
          <span>Read and write</span>
          <span>Load model and graph</span>
        </div>
        <div className={styles.workspace}>
          <strong>Workspace namespace</strong>
          <span className={styles.runtimes}>Connector runtimes</span>
          <span className={styles.jobs}>Workflows and Ballista</span>
          <span className={styles.server}>Model server (optional)</span>
        </div>
        <div className={styles.link} />
      </div>
    </figure>
  );
}
