using graphnotelm.Core.Models;
using graphnotelm.Core.Utils.Tools;

namespace graphnotelm.Tests
{
    public class GraphContentToolsTests
    {
        private readonly NoteGraphDocument _document = TestData.NewDocument(Guid.NewGuid());
        private readonly Guid _prerequisiteOf = Guid.NewGuid();
        private readonly Guid _relatedTo = Guid.NewGuid();

        public GraphContentToolsTests()
        {
            _document.Relationships[_prerequisiteOf] = new RelationshipDefinition { Name = "is a prerequisite of", Inverse = "requires" };
            _document.Relationships[_relatedTo] = new RelationshipDefinition { Name = "related to", IsBidirectional = true };
        }

        private NoteNode AddNode(string title)
        {
            var node = TestData.NewNode(title);
            _document.Nodes[node.Id] = node;
            return node;
        }

        private static void Link(NoteNode source, NoteNode target, Guid relationshipId)
            => source.Relationships.Add(new NodeRelationship { TargetNodeId = target.Id, RelationshipId = relationshipId });

        [Fact]
        public void GetNodeByTitle_ListsLinksInBothDirections()
        {
            var algebra = AddNode("Algebra");
            var calculus = AddNode("Calculus");
            var geometry = AddNode("Geometry");
            Link(algebra, calculus, _prerequisiteOf);
            Link(geometry, calculus, _relatedTo);

            var result = new GraphContentTools(_document).GetNodeByTitle("calculus")!;

            Assert.Collection(result.Relationships.OrderBy(r => r.OtherNodeTitle),
                r =>
                {
                    Assert.Equal("Algebra", r.OtherNodeTitle);
                    Assert.Equal("incoming", r.Direction);
                    Assert.Equal("Calculus requires Algebra", r.Reads);
                },
                r =>
                {
                    Assert.Equal("Geometry", r.OtherNodeTitle);
                    Assert.Equal("two-way", r.Direction);
                });
        }

        [Fact]
        public void GetNodeByTitle_ListsATwoWayPairOnce()
        {
            var a = AddNode("A");
            var b = AddNode("B");
            Link(a, b, _relatedTo);
            Link(b, a, _relatedTo);

            var result = new GraphContentTools(_document).GetNodeByTitle("A")!;

            Assert.Single(result.Relationships);
        }

        [Fact]
        public void GetNodeByTag_MatchesNameIgnoringCase_AndIncludesLinks()
        {
            var tagId = Guid.NewGuid();
            _document.Tags[tagId] = new TagDefinition { Name = "Math" };
            var a = AddNode("A");
            var b = AddNode("B");
            a.Tags.Add(tagId);
            Link(a, b, _prerequisiteOf);

            var tools = new GraphContentTools(_document);

            var tagged = Assert.Single(tools.GetNodeByTag("math"));
            Assert.Equal("A", tagged.Title);
            Assert.Single(tagged.Relationships);
            Assert.Empty(tools.GetNodeByTag("no such tag"));
        }
    }
}
