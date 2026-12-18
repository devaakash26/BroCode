import { prisma } from '@/app/lib/db';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { notFound, permanentRedirect } from 'next/navigation';
import CodeEditor from '@/app/components/problems/code-editor';
import Link from 'next/link';
import ProblemSplit from '@/app/components/problems/ProblemSplit';
import { ChevronLeft, BookOpen, Info, Zap } from 'lucide-react';
import BookmarkButton from '@/app/components/problems/BookmarkButton';
import JsonLd from '@/app/components/seo/JsonLd';
import { pageMetadata, parseProblemParam, problemDescription, problemJsonLd, problemKeywords, problemPath } from '@/lib/seo';
import { getProblemSeo } from './seo-data';

export async function generateMetadata({ params }) {
  const problem = await getProblemSeo(params.id);
  if (!problem) {
    return { title: 'Problem Not Found', robots: { index: false, follow: false } };
  }
  // One URL per problem: /problems/<id> and stale slugs 308 to the canonical
  // slug. Done here because metadata resolves before the streamed response
  // (loading.jsx) commits a 200; the page repeats the check as a fallback.
  if (`/problems/${params.id}` !== problemPath(problem)) {
    permanentRedirect(problemPath(problem));
  }

  const difficulty = problem.difficulty.charAt(0) + problem.difficulty.slice(1).toLowerCase();
  return pageMetadata({
    title: `${problem.title} – ${difficulty} DSA Problem`,
    description: problemDescription(problem),
    path: problemPath(problem),
    keywords: problemKeywords(problem),
    type: 'article',
    image: { url: `${problemPath(problem)}/opengraph-image`, width: 1200, height: 630, alt: `${problem.title} – ${difficulty} coding problem on BroCode` },
    // Group-only problems can be public to members but aren't for search engines.
    noIndex: problem.isCustom,
    extra: {
      openGraph: {
        publishedTime: problem.createdAt.toISOString(),
        modifiedTime: problem.updatedAt.toISOString(),
        tags: problem.tags,
      },
    },
  });
}

async function getProblem(id, userId) {
  const problem = await prisma.problem.findUnique({
    where: { 
      id,
      isPublic: true,
    },
    include: {
      testCasesRel: {
        where: { isExample: true },
        select: {
          id: true,
          input: true,
          expectedOutput: true,
          explanation: true,
          isExample: true
        },
      },
      submissions: {
        where: { userId },
        orderBy: { submittedAt: 'desc' },
        take: 1,
        select: {
          id: true,
          code: true,
          language: true,
          status: true,
          submittedAt: true,
        },
      },
      bookmarks: {
        where: {
          userId: userId || '',
        },
      },
    },
  });

  if (!problem) {
    return null;
  }

  // Get the previous submission if available
  const lastSubmission = problem.submissions[0] || null;
  const isBookmarked = problem.bookmarks.length > 0;

  return {
    ...problem,
    testCases: problem.testCasesRel, // Map testCasesRel to testCases for compatibility
    lastSubmission,
    isBookmarked,
  };
}

export default async function ProblemDetailPage({ params }) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  
  const problem = await getProblem(parseProblemParam(params.id), userId);

  if (!problem) {
    notFound();
  }

  const canonicalPath = problemPath(problem);
  if (`/problems/${params.id}` !== canonicalPath) {
    permanentRedirect(canonicalPath);
  }

  const initialCode = problem.lastSubmission?.code || '';
  const initialLanguage = problem.lastSubmission?.language || 'cpp';

  return (
    <div className="max-w-[1680px] mx-auto px-4 sm:px-6 py-4">
      {!problem.isCustom && <JsonLd data={problemJsonLd(problem)} />}
      <div className="flex items-center mb-3">
        <Link 
          href="/problems" 
          className="inline-flex items-center text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
        >
          <ChevronLeft className="h-4 w-4 mr-1" />
          Back to Problems
        </Link>
      </div>

      <ProblemSplit
        left={
        <div className="h-full overflow-y-auto rounded-xl bg-white dark:bg-[#0f141d] border border-gray-200 dark:border-white/[0.07] [scrollbar-width:thin]">
          <div className="p-6">
            <div className="flex justify-between items-start">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold">{problem.title}</h1>
                  {session && <BookmarkButton problemId={problem.id} initialBookmarked={problem.isBookmarked} />}
                </div>
                <div className="mt-2 flex items-center gap-3">
                  <span 
                    className={`px-2 py-1 text-xs font-semibold rounded-full 
                      ${problem.difficulty === 'EASY' ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200' : 
                        problem.difficulty === 'MEDIUM' ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200' : 
                          'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'}`}
                  >
                    {problem.difficulty.charAt(0) + problem.difficulty.slice(1).toLowerCase()}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {problem.tags.map((tag) => (
                      <span 
                        key={tag} 
                        className="px-2 py-1 text-xs bg-gray-100 dark:bg-gray-700 rounded-full"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6">
              <div className="problem-statement" dangerouslySetInnerHTML={{ __html: problem.description }} />
            </div>

            {problem.testCases.length > 0 && (
              <div className="mt-8">
                <h3 className="text-lg font-semibold mb-4">Example Test Cases</h3>
                <div className="space-y-4">
                  {problem.testCases.map((testCase, index) => (
                    <div key={testCase.id} className="bg-gray-50 dark:bg-gray-900 p-4 rounded-lg">
                      <h4 className="font-medium mb-2">Example {index + 1}</h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <p className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">Input:</p>
                          <pre className="bg-gray-100 dark:bg-gray-800 p-2 rounded text-sm overflow-x-auto">
                            {testCase.input}
                          </pre>
                        </div>
                        <div>
                          <p className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">Output:</p>
                          <pre className="bg-gray-100 dark:bg-gray-800 p-2 rounded text-sm overflow-x-auto">
                            {testCase.expectedOutput}
                          </pre>
                        </div>
                      </div>
                      {testCase.explanation && (
                        <div className="mt-2">
                          <p className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">Explanation:</p>
                          <p className="text-sm text-gray-700 dark:text-gray-300">{testCase.explanation}</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Last Submission Info */}
            {problem.lastSubmission && (
              <div className="mt-8 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                <div className="flex items-start">
                  <Info className="h-5 w-5 text-blue-500 mr-2 flex-shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-medium text-blue-700 dark:text-blue-300">Previous Submission</h3>
                    <p className="mt-1 text-sm text-blue-600 dark:text-blue-400">
                      You previously submitted a solution on {new Date(problem.lastSubmission.submittedAt).toLocaleString()}.
                      Status: <span className={`font-medium ${
                        problem.lastSubmission.status === 'ACCEPTED' ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
                      }`}>
                        {problem.lastSubmission.status.replace(/_/g, ' ')}
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        }
        right={
        <div className="relative h-[80vh] lg:h-full overflow-hidden rounded-xl bg-white dark:bg-[#0f141d] border border-gray-200 dark:border-white/[0.07]">
          <CodeEditor 
            problemId={problem.id}
            initialCode={initialCode || (problem.templateCode && problem.templateCode[initialLanguage])}
            initialLanguage={initialLanguage}
            templateCode={problem.templateCode}
            testCases={problem.testCases}
          />
        </div>
        }
      />
    </div>
  );
} 