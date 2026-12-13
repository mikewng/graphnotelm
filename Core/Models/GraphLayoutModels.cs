namespace graphnotelm.Core.Models
{
    // Where a note sits in the graph view, in the view's own coordinates. Layout view state
    // lives apart from the note itself, so moving a note never rewrites its content.
    public class NodePosition
    {
        public Guid NodeId { get; set; }
        public double X { get; set; }
        public double Y { get; set; }
    }

    public static class GraphLayoutNames
    {
        // The graph view keeps one arrangement per spacing: its natural layout and its compact one.
        public const string Natural = "natural";
        public const string Compact = "compact";

        public static bool IsKnown(string? name) => name is Natural or Compact;
    }
}
