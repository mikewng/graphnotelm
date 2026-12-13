using graphnotelm.Core.Models;
using System.ComponentModel;

namespace graphnotelm.Core.Utils.Tools
{
    public record NodeResult(
        Guid Id,
        string Title,
        string Note,
        float ConfidenceScore,
        IReadOnlyList<NodeRelationshipResult> Relationships
    );

    // One link between this node and another. Direction is "outgoing" (this node → other),
    // "incoming" (other → this node) or "two-way"; Reads spells the link out as a sentence.
    public record NodeRelationshipResult(
        Guid OtherNodeId,
        string OtherNodeTitle,
        string RelationshipType,
        string Direction,
        string Reads
    );

    public class GraphContentTools
    {
        private readonly NoteGraphDocument _document;
        private readonly GraphView _view;

        public GraphContentTools(NoteGraphDocument document, GraphView? view = null)
        {
            _document = document;
            _view = view ?? new GraphView(document);
        }

        [Description("Gets a single node's full content by its title. Returns the ID, title, note content, confidence score, and all relationships.")]
        public NodeResult? GetNodeByTitle(
            [Description("The title of the node.")]
            string nodeTitle)
        {
            var node = _document.Nodes.Values
                .FirstOrDefault(n => string.Equals(n.Title.Trim(), nodeTitle.Trim(), StringComparison.OrdinalIgnoreCase));
            return node is null ? null : ToResult(node);
        }

        [Description("Gets a single node's full content by its ID. Returns the title, note content, confidence score, and all relationships.")]
        public NodeResult? GetNodeById(
            [Description("The ID of the node to retrieve. Must be a valid GUID string.")]
            string noteNodeId)
        {
            if (!Guid.TryParse(noteNodeId, out var id) || !_document.Nodes.TryGetValue(id, out var node))
                return null;
            return ToResult(node);
        }

        [Description("Gets the list of tags that are associated with the graph.")]
        public List<string> GetListOfTags()
        {
            return _document.Tags.Values.Select(t => t.Name).ToList();
        }

        [Description("Gets multiple nodes' full content by their titles in one call. Use this instead of calling GetNodeByTitle repeatedly when you need several nodes.")]
        public List<NodeResult?> GetNodesByTitles(
            [Description("Array of node titles to retrieve.")]
            string[] nodeTitles)
        {
            return nodeTitles.Select(t => GetNodeByTitle(t)).ToList();
        }

        [Description("Gets every node that carries the named tag, with each node's content and relationships. Returns an empty list when no tag has that name.")]
        public List<NodeResult> GetNodeByTag(
            [Description("The tag's name (case-insensitive).")]
            string tagName)
        {
            var tagIds = _document.Tags
                .Where(t => string.Equals(t.Value.Name.Trim(), tagName.Trim(), StringComparison.OrdinalIgnoreCase))
                .Select(t => t.Key)
                .ToHashSet();
            if (tagIds.Count == 0)
                return new List<NodeResult>();

            return _document.Nodes.Values
                .Where(node => node.Tags.Any(tagIds.Contains))
                .Select(ToResult)
                .ToList();
        }

        private NodeResult ToResult(NoteNode node)
            => new(node.Id, node.Title, node.Note, _view.GetConfidence(node.Id), RelationshipsOf(node.Id));

        // Links stored on the node and links other nodes made to it. A two-way link is listed once,
        // whichever note it's stored on.
        private List<NodeRelationshipResult> RelationshipsOf(Guid nodeId)
        {
            var title = _document.Nodes[nodeId].Title;
            string TitleOf(Guid id) => _document.Nodes.TryGetValue(id, out var n) ? n.Title : "unknown";

            var results = new List<NodeRelationshipResult>();
            var seenTwoWay = new HashSet<(Guid, Guid)>();
            void Add(NodeRelationship edge, bool outgoing)
            {
                var other = edge.TargetNodeId;   // in reverse adjacency, this is the source
                if (!_document.Nodes.ContainsKey(other)) return;
                var rel = _document.Relationships.GetValueOrDefault(edge.RelationshipId);
                var name = rel?.Name ?? "relates to";
                if (rel?.IsBidirectional == true)
                {
                    if (!seenTwoWay.Add((other, edge.RelationshipId))) return;
                    results.Add(new(other, TitleOf(other), name, "two-way", $"{title} {name} {TitleOf(other)} (both ways)"));
                }
                else if (outgoing)
                    results.Add(new(other, TitleOf(other), name, "outgoing", $"{title} {name} {TitleOf(other)}"));
                else
                {
                    var reads = string.IsNullOrWhiteSpace(rel?.Inverse)
                        ? $"{TitleOf(other)} {name} {title}"
                        : $"{title} {rel!.Inverse} {TitleOf(other)}";
                    results.Add(new(other, TitleOf(other), name, "incoming", reads));
                }
            }

            foreach (var edge in _view.GetOutgoing(nodeId)) Add(edge, outgoing: true);
            foreach (var edge in _view.GetIncoming(nodeId)) Add(edge, outgoing: false);
            return results;
        }

    }
}
