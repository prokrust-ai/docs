// Mermaid's flowchart tooltips call selection.transition() on mouseout.
// Import the registration directly so webpack keeps it when tree-shaking D3.
import 'd3-transition';

export {default} from '@theme-original/Mermaid';
